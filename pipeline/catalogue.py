"""Step 1d. Living species that the Catalogue of Life accepts and the tree does not have.

Each one hangs from its genus. Which species of the genus are its closest relatives is not known here, so its place is marked as uncertain. If the tree
does not have the genus either, the genus is added to the smallest group around it that the tree does have, in most cases its family.

Nothing may be on the tree twice. So these are left out:
- a species that the tree has under another name. The accepted name becomes another name of what is there, so that the search finds it;
- a species that the tree may have under another name, because the lists do not tell for sure (see doubles.py);
- a species that the Catalogue has twice, once under the name that the tree has;
- names that the Catalogue accepts only provisionally. Most come from one old list of weevils, with many names for the same species;
- larvae of worms that were named before anyone knew the adult, such as Cercaria: the adult may be on the tree;
- viruses, and crosses without an article in Wikipedia;
- what died out before the year 1500. The Paleobiology Database places the extinct species.
Of the species that a list does not call living or extinct, those in groups that are mostly known as fossils are left out as well.
"""
import collections
import csv
import os

import pandas as pd

import doubles
import split_groups
import status
from common import CATALOGUE, LEVEL, SAME, WORK, catalogue_number, curated, load, log, ott, placed_by_studies, raw, read_taxonomy, save
from doubles import MAYBE, OTHER, sound, stem
from hang import BROAD_GROUP, SPLIT_GROUP, Hang, home, in_order
from lists import Catalogue, Wikipedia, accepted_authors, one_for_ncbi, open_tree_links, other_lists, wikidata_links
from living import ExtinctGroups
from match import BROAD
from once import BINOMIAL, Dna
from regroup import not_again
from status import CROSS, bare, plain, shown, spelling

KINGDOMS = {'Metazoa', 'Archaeplastida', 'Fungi', 'Bacteria', 'Archaea'}       # the rest of life has none that all lists agree about
LARVAE = {'Agamomermis', 'Cercaria', 'Diplostomulum', 'Metacercaria', 'Neascus', 'Sparganum', 'Tetracotyle'}
KNOWN = {'IUCN', 'checked by hand', 'seen alive'}           # reasons of status.Judge: another list or a study says whether a species is alive


class OnTree:
    """Which species the tree has, and at which points: now, as a species. only_part: as strains or subspecies. other: under another name. stands: id -> the
    accepted name that it stands for, if its name here is an older one, see namesakes.py."""

    def __init__(self, living, ranked, tax, fossils):
        self.now, self.only_part, self.parts, self.other = (collections.defaultdict(list) for _ in range(4))
        self.label, self.stands = living['label'], living['stands']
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

    def means(self, v, name):
        """Can this point be the accepted species with this name? Two people can give the same name to different species, see namesakes.py."""
        return self.stands.get(ott(self.label[v]), name) == name

    def older(self, old, name):
        """Points with an older name of an accepted species, without those that stand for another one."""
        return [v for v in self.now.get(old) or self.only_part.get(old, ()) if self.means(v, name)]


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
            level, rank, there = self.kin.level(g, o), self.hang.rank(o), o in self.hang.here or o in self.hang.split
            # Some people count as a genus what others have inside one: Nyssorhynchus, mosquitoes that carry malaria in South America, is a subgenus of Anopheles here.
            low = rank == 'subgenus' and there and level is not None and level <= LEVEL['family']
            if level is not None and (low or rank in ('genus', 'no rank', 'no rank - terminal')) and self.same_genus(g, o, level):
                found.append((low, not there, level, o))
        return min(found)[3] if found else 0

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


def under_older_names(cat, tree, kin, living, ranked, tax, studies, wikipedia=Wikipedia(), dna=Dna):
    """Accepted species that the tree has under an older name only, if the accepted name can take its place: id -> (point, id of the accepted name). That is so if
    Open Tree knows the accepted name too but leaves it out of its tree: Malassezia furfur, a yeast of our skin, which it has as Cryptococcus ovalis. The
    other reasons are that the older name has led the species into a wrong family, and that somebody else agrees with the Catalogue about the name: Wikipedia
    calls the sperm whale Physeter macrocephalus too, and not Physeter catodon. If it does not tell, then NCBI can. So can the tree, if the species stands in
    the genus of its accepted name already: "Borreliella americana" is a Borrelia there. Such a species keeps its id. If the name here is the accepted one of
    another species, see curated/namesakes.csv, then the species gets its own name in any case.

    studies: ids that a study has placed: those stay where they are. Some lists in the Catalogue are old. So the name here stays if it is the one that NCBI
    uses, and nothing else speaks for the accepted one. What once.py has taken out is not brought back. Returns the species, the points that stay where they
    are, and the species with a name that somebody else agrees about."""
    label, parent, out, count = living['label'], living['parent'], {}, collections.Counter()
    here, studied, agreed, there, taken = {ott(l): v for v, l in enumerate(label) if ott(l)}, set(), set(), set(), set()
    for v in map(here.get, studies & set(here)):
        studied |= {v, parent[v]}           # a species with subspecies is studied if one of them is
    absent, decided = collections.defaultdict(list), {plain(tax[o][0]) for o in living['same']}
    for o, x in tax.items():
        if x[1] == 'species' and o not in here and plain(x[0]) in tree.other:
            absent[plain(x[0])].append(o)

    def genus_around(v):
        while v > 0:
            v = parent[v]
            o = ott(label[v])
            if o and LEVEL.get(ranked[o][1], 0) >= LEVEL['genus']:
                return plain(ranked[o][0]) if ranked[o][1] == 'genus' else None
    names, silent = {}, set()                 # silent: Wikipedia does not tell
    for i, name in cat.name.items():
        points = set(tree.other.get(name, ()))
        if len(points) != 1 or name in tree.now or name in tree.only_part or name in decided or not BINOMIAL.fullmatch(name):
            continue
        v, = points
        o = ott(label[v])
        level, old = kin.level(i, o), plain(ranked[o][0])
        if level is None or ranked[o][1] != 'species' or len(tree.now[old]) != 1 or old in cat.accepted and tree.means(v, old):
            continue
        names[i] = v, next((a for a in absent[name] if kin.close(i, a)), 0) or o, old, level
        genus, told = name.split(' ')[0], wikipedia.agrees(name, old)
        if old in cat.accepted:
            agreed.add(i)
            taken.add(i)
        elif told:
            agreed.add(i)
        elif genus != old.split(' ')[0] and genus_around(v) == genus:
            agreed.add(i)
            studied.add(v)
            there.add(i)
        elif told is None:
            silent.add(i)
    used = dna({cat.name[i] for i in names} | {old for _, _, old, _ in names.values()}).used
    for i, (v, own, old, level) in names.items():
        o, name = ott(label[v]), cat.name[i]
        newer, older = spelling(name) in used, spelling(old) in used
        if i in silent and newer and not older:
            agreed.add(i)
        elif i not in agreed:
            if own == o and (level <= LEVEL['superfamily'] or v in studied):
                continue
            if older and not newer and (own != o or old in wikipedia.called and name not in wikipedia.called):
                count['NCBI uses the older name'] += 1
                continue
        out[i] = v, own
        count['its name here is the one of another species' if i in taken else 'in its genus already' if i in there else 'NCBI agrees' if i in silent & agreed else
              'Wikipedia agrees' if i in agreed else 'known to Open Tree, place from a study' if v in studied else 'known to Open Tree' if own != o else 'in another family'] += 1
    log('only here under an older name, and the accepted one may take its place', dict(count))
    return out, studied, agreed


def rename_parts(owners, cat, tree, living, ranked, tax, wikipedia=Wikipedia(), dna=Dna):
    """A few species are on the tree only in parts, such as the strains of "Borreliella burgdorferi", which causes Lyme disease. The parts and the species, whose
    name stands at most of them, get the accepted name as well, if Wikipedia agrees, or NCBI. owners: older name -> species of the Catalogue."""
    label, also, out = living['label'], living['also'], {}
    free = {old: cat.name[i] for old, i in owners.items() if old not in cat.accepted and old not in tree.now and BINOMIAL.fullmatch(cat.name[i])}
    free = {old: name for old, name in free.items() if name not in tree.now and name not in tree.only_part}
    used = dna(set(free) | set(free.values())).used
    for old, name in free.items():
        told = wikipedia.agrees(name, old)
        if not told and not (told is None and spelling(name) in used and spelling(old) not in used):
            continue
        for v in tree.only_part[old]:
            o = ott(label[v])
            part = ranked[o][0]
            if part.startswith(old + ' '):
                new = name + part[len(old):]
                ranked[o] = (new, *ranked[o][1:])
                also[new] = [part, *(n for n in also.pop(part, ()) if n != new)]
            while tax[o][1] != 'species':
                o = tax[o][4]
            tax[o] = ranked[o] = (name, *tax[o][1:])
        also[name] = [old, *(n for n in also.pop(old, ()) if plain(n) != name)]
        out[old] = name
    log('species that are here only in parts, with their accepted name now', out)
    return out


def settled_by_hand(table, cat):
    """Rows of a hand-checked table about accepted species of the Catalogue. Its ids can change with a new release, so the name must be the same too."""
    for r in curated(table):
        if cat.name.get(r['id']) != r['name']:
            raise SystemExit(f"{table}: {r['id']} {r['name']} is not an accepted species of the Catalogue")
        yield r


def by_hand(cat):
    """Names that look alike, settled by hand: id of an accepted species -> {name on the tree: 'one' species, 'two', or 'unclear'}."""
    pairs = collections.defaultdict(dict)
    for r in settled_by_hand('one_or_two.csv', cat):
        pairs[r['id']][plain(r['here'])] = r['species']
    return dict(pairs)


def find_missing(cat, tree, kin, living, known=lambda name: False, crosses=(), more=(), pairs={}, fossils=(), mistakes=()):
    """Accepted species that the tree does not have by name: id -> name. Without those that the Catalogue calls extinct, unless another list knows what became
    of them (known: says so for a name), and without crosses, unless they have an article in Wikipedia (crosses: their names), such as peppermint. Also those
    that the tree has under an older name: (id, name on the tree, why), and names on the tree that may stand for a missing one: id -> names.
    more: ids of other species that the next steps need to know more about. pairs: see by_hand(). fossils: ids of fossils that other lists take for the living
    organism with the same name, see curated/catalogue_fossils.csv. mistakes: ids of names that are no species of their own, see curated/catalogue_mistakes.csv."""
    count, missing, another, maybe = collections.Counter(), {}, [], {}
    label = living['label']
    settled = lambda i, old: pairs.get(i, {}).get(old)
    akin = lambda i, old: [v for v in tree.older(old, cat.name[i]) if settled(i, old) in (None, 'one') and kin.close(i, ott(label[v]))]
    possible = lambda i, old: settled(i, old) != 'two' and any(kin.level(i, ott(label[v])) is not None for v in tree.older(old, cat.name[i]))
    wrong = {r['name'] for r in curated('wrong_group.csv') if r['what'] in ('twice', 'old', 'extinct')}        # not to be added again
    wrong |= {r['name'] for r in curated('fossil_types.csv')}
    absent, far = [], []
    for i, name in cat.name.items():
        if name in tree.now:
            if not akin(i, name):
                far.append(i)
        elif not (name in tree.only_part or name in tree.other or name in wrong):
            absent.append(i)
    # The tree has the name, but in a group that does not fit, or for another species. This is another organism if the kingdom differs. Otherwise it is most
    # likely the same one, in a place that the two lists do not agree about.
    twins = {i for i in far if all(not tree.means(v, cat.name[i]) or kin.strangers(i, ott(label[v])) for v in tree.now[cat.name[i]])}
    absent += twins
    count['on the tree'] = len(cat.name) - len(absent)
    count['of them in another group there'] = len(far) - len(twins)
    cat.details([*absent, *more])
    for i in absent:
        name, x = cat.name[i], cat.about[i]
        # An older name of the species itself, or else of a part of it, such as a subspecies.
        sure = [old for old in pairs.get(i, ()) if settled(i, old) == 'one' and old in tree.now] or next(filter(None, ([old for old in dict.fromkeys(some[i]) if old not in cat.accepted and akin(i, old)] for some in (cat.older, cat.within))), ())
        kingdom = kin.kingdom(kin.around(i)) if name in tree.extinct else ''
        if x.kind == 'viruses':
            count['virus'] += 1
        elif i in mistakes:
            count['a mistake of the Catalogue'] += 1
        elif name in tree.extinct and (not kingdom or tree.extinct[name] & {'', kingdom}):
            count['on the tree as an extinct species'] += 1
        elif sure:
            another += [(i, old, 'synonym') for old in sure]
            count['on the tree under another name'] += 1
        elif x.status != 'accepted' or 'doubtful' in x.note:
            count['only provisionally accepted'] += 1
        elif (x.cross or CROSS.search(x.written)) and name not in crosses:
            count['cross'] += 1
        elif i in fossils or x.extinct == 'true' and not known(name):
            count['extinct'] += 1
        elif not BINOMIAL.fullmatch(name):
            count['not a full name'] += 1
        elif name.split(' ')[0] in LARVAE:
            count['larva'] += 1
        else:
            missing[i] = name
            if some := [old for old in dict.fromkeys([*cat.older[i], *cat.within[i], *cat.unclear[i]]) if old not in cat.accepted and possible(i, old)]:
                maybe[i] = some
    log('accepted species', dict(count), 'missing by name', len(missing), 'of them with the name of another organism', len(twins & set(missing)))
    return missing, another, maybe


LARGE = 'family', 'superfamily', 'order'


def sort_out(missing, maybe, cat, tree, kin, living, ranked, tax, judge, pairs={}):
    """Which missing species are really new? Returns their ids, those that are on the tree under another name, notes about what is left out, what other lists
    know about the new ones (id -> living, or extinct for what died out lately), and families for genera that have none in the Catalogue.
    pairs: see by_hand()."""
    label, parent = living['label'], living['parent']
    unknown = {name for name in tree.now if name not in cat.names and name.count(' ') == 1}       # on the tree, but the Catalogue does not know the name
    authors, links, gone, families = other_lists(missing, unknown, cat)
    open_tree_links(missing, unknown, cat, tax, links)
    wikidata_links(missing, unknown, cat, tax, living['same'], links)

    # The names that only the tree has: by family or larger group together with the second word, and by genus together with the sound of the second word.
    near, sounds, cache, alike = collections.defaultdict(set), collections.defaultdict(set), {}, doubles.Nearly(unknown)
    often = collections.Counter((order, stem(name.split(' ')[1])) for name, order in cat.orders() if name.count(' ') == 1)      # accepted species of an order with one word

    def homes(v):
        """Families, superfamilies and orders around a name, on the tree and in Open Tree's whole list. Some families are not one branch on the tree, such as the
        scarab beetles."""
        up = parent[v]
        if up not in cache:
            cache[up], u = set(), up
            while u > 0:
                if ott(label[u]) and ranked[ott(label[u])][1] in LARGE:
                    cache[up].add(ranked[ott(label[u])][0])
                u = parent[u]
        out, o = set(cache[up]), ott(label[v])
        while o in tax:
            if tax[o][1] in LARGE:
                out.add(tax[o][0])
            o = tax[o][4]
        return out
    for name in unknown:
        genus, second = name.split(' ')
        sounds[genus, sound(second)].add(name)
        for v in tree.now[name]:
            for group in homes(v):
                near[group, stem(second)].add(name)
    log('names that only the tree has', len(unknown))

    count, new, another, report, known = collections.Counter(), [], [], [], {}
    for i, name in missing.items():
        x, (genus, second) = cat.about[i], name.split(' ')
        ending = stem(second)
        say = lambda old: doubles.verdict(x.author, authors.get(old, ()))
        apart = {old for old, x in pairs.get(i, {}).items() if x != 'one'}
        akin = lambda old: old not in apart and any(kin.close(i, ott(label[v])) for v in tree.now[old])

        def told(why, found):
            another.extend((i, old, why) for old in found)
            count[f'on the tree under another name: {why}'] += bool(found)
            return found

        def below(genus, ending):
            """Subspecies and varieties on the tree with this genus and last word. In another genus only the full name tells: Saguinus fuscicollis illigeri is
            the saddle-back tamarin Leontocebus illigeri now."""
            found = (ranked[ott(label[v])][0] for v in tree.parts.get(genus + ' ' + ending, ()) if kin.close(i, ott(label[v])))
            return [part for part in found if plain(part) not in apart]
        linked = [old for old in links.get(i, ()) if old != name and akin(old)]
        close = [old for old in (*linked, *maybe.get(i, ())) if old.split(' ')[0] == genus and doubles.nearly(old.split(' ')[1], second) and akin(old)]
        spelled = {old for own in [name, *cat.older[i], *cat.within[i]] if own.count(' ') == 1 for old in sounds.get((own.split(' ')[0], sound(own.split(' ')[1])), ()) if akin(old)}
        nearly = {old for old in alike.like(name) if akin(old) and not doubles.others(x.author, authors.get(old, ()))}
        family = near.get((x.family, ending), set()) - apart if x.family else ()
        parts = list(dict.fromkeys([*(part for old in map(bare, cat.older[i]) if old.count(' ') > 1 for part in below(old.split(' ')[0], stem(old.split(' ')[-1])) if bare(part) == old),
                                    *below(genus, ending)]))
        if told('another list says so', [old for old in linked if stem(old.split(' ')[1]) == ending and say(old) != OTHER]):
            continue
        other = {part: (word != second) + (stem(word) != ending) for part, word in ((part, part.split(' ')[-1]) for part in parts)}
        if told('a subspecies or variety', [part for part in parts if other[part] == min(other.values())]):       # the very same word, or else the same but for its ending
            continue
        if told('spelled differently', [*(old for old in spelled if say(old) != OTHER), *close, *(old for old in nearly if old[-3:] == name[-3:] and doubles.same_people(x.author, authors.get(old, ())))]):
            continue
        if told('same author and year', [old for old in family if say(old) == doubles.SAME]):
            continue
        order = [old for old in near.get((x.order, ending), set()) - apart if authors.get(old) and say(old) != OTHER] if x.order else []
        if often[x.order, ending] < 2:          # no other species of the order has this word. Moths of one superfamily often were in another family before.
            order += [old for a in cat.above(i) if cat.groups[a][1] == 'superfamily' for old in near.get((cat.groups[a][0], ending), set()) - apart if not authors.get(old)]
        perhaps = [*(old for old in apart if pairs[i][old] == 'unclear'), *maybe.get(i, ()), *linked, *spelled, *nearly, *(old for old in family if say(old) == MAYBE), *order]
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


def twice_there(new, cat, tree, kin):
    """The Catalogue has some species twice, because its lists overlap: the common wasp is Vespula vulgaris in one and Paravespula vulgaris in another. NCBI knows
    that these are two names of one organism. But it mixes up some species with the same name, such as the Libellula cyanea of Fabricius and the one of Müller.
    So the second word must be the same, and the author too. new: ids of species that the tree seems to lack.
    Returns (id, name on the tree, why) for those that it has."""
    ids, out = collections.defaultdict(list), []
    for i in new:
        ids[cat.name[i]].append(i)
    pairs, whose = one_for_ncbi(ids.keys(), tree.now.keys())
    authors = accepted_authors({old for _, old, _ in pairs})
    for name, old, _ in pairs:
        for i in ids[name]:
            if any(kin.close(i, ott(tree.label[v])) for v in tree.now[old]) and doubles.one_author([cat.about[i].author], authors.get(old, ()) if old in cat.accepted else whose[old]):
                out.append((i, old, 'the Catalogue has it twice'))
    log('species that the Catalogue has twice', len({i for i, *_ in out}), [(cat.name[i], old) for i, old, _ in out[:8]])
    return out


def hang_new(new, known, cat, groups, hang, living, extinct_groups, older={}, studied=(), agreed=()):
    """Adds the new species, and the genera that the tree does not have. Returns notes about what was done. older, studied, agreed: see under_older_names().
    Those species are here already. They get the accepted name, and go to its genus, if that is at least as close to what the Catalogue says. If it is not,
    then the older name stays too, unless somebody else agrees about the accepted one."""
    count, by_genus, label = collections.Counter(), collections.defaultdict(list), hang.label
    genus_of = lambda name: name.split(' ')[0]
    in_place = {i for i, (v, _) in older.items() if v in studied or genus_of(hang.ranked[ott(label[v])][0]) == genus_of(cat.name[i])
                and groups.kin.level(i, ott(label[v])) <= LEVEL['superfamily']}
    for i in (*new, *(i for i in older if i not in in_place)):
        by_genus[cat.genus(cat.about[i].up)].append(i)
    note = lambda i, how, name: (i, cat.name[i], cat.about[i].author, how, name)
    report, where, taken, fresh, tax = [], collections.Counter(), set(), {}, hang.tax
    moved = {v for v, _ in older.values()}
    is_cross = lambda i: cat.about[i].cross or CROSS.search(cat.about[i].written)
    name_of = lambda i: shown(cat.about[i].written) if is_cross(i) else cat.name[i]

    def add(i, o, place, how):
        v = hang.add(catalogue_number(i), (name_of(i), 'species', False, False, o), *place)
        if is_cross(i):
            living['crosses'].add(v)
        if known.get(i) == 'extinct':
            living['gone'][v] = (cat.name[i], 'IUCN')
        where[how] += 1
        report.append(note(i, how, hang.ranked[o][0] if o in hang.ranked else tax[o][0]))

    pieces = collections.defaultdict(list)          # subspecies and varieties of the species that get another name
    for w in range(1, len(hang.parent)) if older else ():
        v = hang.parent[w]
        while v > 0 and not ott(label[v]):          # a split within the species, which has no name
            v = hang.parent[v]
        if v in moved and ott(label[w]):
            pieces[v].append(w)

    def rename(i, o=0, place=None):
        """The accepted name instead of the older one, also for its subspecies, if the Catalogue has them. o: its genus or group. place: as in hang.add(), if
        the species moves there."""
        v, own = older[i]
        for w in pieces[v]:
            n = ott(label[w])
            part, new = hang.ranked[n][0], cat.name[i] + hang.ranked[n][0][len(hang.ranked[ott(label[v])][0]):]
            if part.startswith(hang.ranked[ott(label[v])][0] + ' ') and plain(new) in cat.parts:
                hang.rename(w, n, (new, *hang.ranked[n][1:]))
                living['also'][new] = [part, *living['also'].pop(part, ())]
                count['subspecies with the new name too'] += 1
        was, also = ott(label[v]), living['also']
        old, _, dna, flag, up = hang.ranked[was]
        hang.rename(v, own, (name_of(i), 'species', dna or tax[own][2], flag, o or up), place)
        if own != was:
            living['same'][was] = own
        if is_cross(i):
            living['crosses'].add(v)
        also[name_of(i)] = [n for n in dict.fromkeys([old, *also.pop(old, ())]) if plain(n) != cat.name[i]]
        living['unlisted'].discard(v)
        where['moved to the genus of its accepted name' if place else 'accepted name instead of the older one'] += 1
        report.append(note(i, 'here with its accepted name instead of', old))

    def better(i, level):
        """Is a place there at least as good as the one that the older name has? level: of the smallest group around it that both lists give."""
        was = groups.kin.level(i, ott(label[older[i][0]]))
        good = level is not None and level <= (LEVEL['superfamily'] if older[i][1] == ott(label[older[i][0]]) else was)
        return good or stay(i)

    def stay(i):
        if i in agreed:
            rename(i)
        else:
            count['older name stays'] += 1
    for i in in_place:
        rename(i)
    for i in by_genus.pop(None, ()):
        o = groups.by_first_word(i)
        if i in older:
            stay(i)
        elif o:
            add(i, o, hang.group(o), 'genus on the tree')
        else:
            count['no genus given'] += 1
            report.append(note(i, 'no genus given', ''))
    for g, some in sorted(by_genus.items()):
        name, o = cat.groups[g][0], groups.genus(g)
        mine = groups.points.get(g)
        if o in hang.here or o in hang.split:
            found, how = hang.group(o), 'genus on the tree' if o in hang.here else 'genus is not one branch'
            some = [i for i in some if i not in older or better(i, groups.kin.level(i, o))]
        else:
            if not mine and extinct_groups.match(name, True, {name for name, _ in groups.kin.around(g)}):
                sure = [i for i in some if cat.about[i].extinct == 'false' or i in known]           # a genus that is known for its fossils
                left = [i for i in some if i not in sure]
                for i in left:
                    if i in older:
                        stay(i)
                    else:
                        count['genus is extinct'] += 1
                        report.append(note(i, 'genus is extinct', name))
                some = sure
                if not some:
                    continue
            around = hang.smaller(groups.around(g), hang.around(o) if o else None)      # the smallest group around it that the tree has, in either list
            if not around:
                for i in some:
                    if i in older:
                        stay(i)
                    else:
                        count['no group around it on the tree'] += 1
                        report.append(note(i, 'no group around it on the tree', name))
                continue
            some = [i for i in some if i not in older or better(i, None if mine else LEVEL.get(hang.rank(around[2]), 99))]
            if not some:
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
            if i in older:
                rename(i, o, found)
            else:
                add(i, o, found, how)
    log('added', dict(hang.count), dict(where), 'left out', dict(count))
    return report


def emptied(parent, before):
    """Groups that held something before and nothing now, because their species have moved. before: how many points hung from each, for the points of then."""
    kids, out = collections.Counter(parent[1:]), set()
    for v in range(len(before)):
        if before[v]:
            while v > 0 and not kids[v] and v not in out:
                out.add(v)
                v = parent[v]
                kids[v] -= 1
    return out


def without_members(parent, label, ranked, tax, older, without_species):
    """Open Tree has about 1,100 groups at the end of a branch, with nothing in them. They are no organisms. Most are old names, such as Prosobranchia for some
    of the snails, or their members stand somewhere else, such as those of the fish family Paedocyprididae. Two kinds are kept, because their members are only
    not listed: those with DNA, such as the archaea called Hadesarchaea, and genera that the Catalogue accepts and has no species of.
    older: is it an older name of another group? without_species: names of those genera. Returns the points that are to go."""
    full, held = set(parent[1:]), set()
    bare = [v for v in range(1, len(parent)) if v not in full and LEVEL.get(ranked[ott(label[v])][1], 0) >= LEVEL['subgenus']]
    for v in set(range(1, len(parent))) - set(bare):
        o = ott(label[v])
        while o and o not in held:
            held.add(o)
            o = tax.get(o, ranked.get(o))[4]

    def stays(o):
        name, rank, dna = ranked[o][:3]
        return o not in held and not older(name) and not CROSS.match(name) and bool(dna or rank == 'genus' and name in without_species)
    return [v for v in bare if not stays(ott(label[v]))]


def numbers_here(wanted, cat, tree, kin, groups, hang, older):
    """What ids of the Catalogue stand for on the tree: id of the Catalogue -> id of the organism or group here, 0 if the tree does not have it. A name alone
    does not tell: Cooksonia is an early land plant and a butterfly. Ids that the Catalogue no longer has are left out, and so are species that the tree has
    only in parts."""
    out, label, named = {}, hang.label, collections.Counter(x[0] for x in cat.groups.values())
    for i in {*wanted, *(cat.again[i] for i in wanted if i in cat.again)}:
        if i in cat.name:
            name, n = cat.name[i], catalogue_number(i)
            points = [v for some in (tree.now, tree.other) for v in some.get(name, ()) if not kin.strangers(i, ott(label[v]))]
            points.sort(key=lambda v: not kin.close(i, ott(label[v])))
            if n in hang.here or points or name not in tree.only_part:
                out[i] = n if n in hang.here else ott(label[older[i][0]]) if i in older else ott(label[points[0]]) if points else 0
        elif i in cat.groups:
            name, rank = cat.groups[i][:2]
            fit = [(kin.level(i, o), o) for o in groups.named.get(SAME.get(name, name), ()) if (rank == 'genus' or not hang.is_low(o)) and (o in hang.here or o in hang.split)]
            fit = [x for x in fit if x[0] is not None]
            if len(fit) == len(groups.named[SAME.get(name, name)]) == 1 and named[name] == 1:      # nothing else has this name
                o = fit[0][1]
            elif rank == 'genus':
                o = groups.genus(i) or catalogue_number(i)
            else:
                o = min((x for x in fit if x[0] <= LEVEL['phylum']), default=(0, 0))[1]
            out[i] = o if o in hang.here or o in hang.split else 0
    out.update((i, out[cat.again[i]]) for i in wanted if cat.again.get(i) in out)
    return out


def names_of_parts(also, here):
    """The tree has some species only as parts, such as Anas cyanoptera septentrionalium. If the genus of the species has changed, then the name of each part has
    changed with it: Spatula cyanoptera septentrionalium. So the search finds them by the new name. here: the names on the tree."""
    parts = collections.defaultdict(list)
    for name in here:
        words = plain(name).split(' ')
        if len(words) > 2 and words[1].islower():
            parts[' '.join(words[:2])].append(name)
    for name in set(also) & set(parts) - set(here):
        for new in also[name]:
            if new.count(' ') == 1 and stem(new.split(' ')[1]) == stem(name.split(' ')[1]):
                for part in parts[name]:
                    also.setdefault(part, []).append(f'{new} {part[len(name) + 1:]}')


def main():
    living, split, fossils = load('completed'), load('open_tree_split'), load('fossils')
    tax = read_taxonomy(living['same'])
    # without what an earlier run of this step has added or called by another name
    ranked = {o: x if x[0] == tax[o][0] else (tax[o][0], x[1], *tax[o][2:]) for o, x in load('taxonomy').items() if o < CATALOGUE or o in tax}
    judge = status.Judge(status.pbdb_species(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)))
    cat, before = Catalogue(judge.again), collections.Counter(living['parent'][1:])
    before = [before[v] for v in range(len(living['parent']))]
    kin = Kin(cat, tax)
    drop_wrong_names(cat, kin, living, ranked)
    tree = OnTree(living, ranked, tax, fossils)
    with open(raw('wikidata', 'crosses.csv'), encoding='utf8') as f:
        crosses = {plain(r['name']) for r in csv.DictReader(f)}
    wikipedia = Wikipedia.read()
    older, studied, agreed = under_older_names(cat, tree, kin, living, ranked, tax, placed_by_studies(living['same']), wikipedia)
    pairs = by_hand(cat)
    fossil, wrong = ({r['id'] for r in settled_by_hand(table, cat)} for table in ('catalogue_fossils.csv', 'catalogue_mistakes.csv'))
    missing, another, maybe = find_missing(cat, tree, kin, living, lambda name: judge(name)[1] in KNOWN, crosses, older, pairs, fossil, wrong)
    new, more, report, alive, families = sort_out(missing, maybe, cat, tree, kin, living, ranked, tax, judge, pairs)
    twice = twice_there(new, cat, tree, kin)
    another += more + twice
    twice = {i for i, *_ in twice}
    new = [i for i in new if i not in twice]
    for i, old, why in another:             # the accepted name becomes another name of what is there, so that the search finds it
        names = living['also'].setdefault(old, [])
        if plain(old) != cat.name[i] not in map(plain, names):
            names.append(shown(cat.about[i].written))
        report.append((i, cat.name[i], cat.about[i].author, f'here under another name: {why}', old))
    hang = Hang(living, ranked, split, tax)
    groups = Groups(cat, kin, hang, tree, another, {cat.name[i].split(' ')[0] for i in (*new, *older)}, families)
    report += hang_new(new, alive, cat, groups, hang, living, ExtinctGroups(fossils), older, studied, agreed)
    for i in cat.twin.keys() & set(new):            # the Catalogue has it under another name as well
        living['also'].setdefault(cat.name[i], []).extend(cat.twin[i])
    genera = {name for name, rank, _, died_out in cat.groups.values() if rank == 'genus' and not died_out} - {name.split(' ')[0] for name in cat.name.values()}
    bare = without_members(living['parent'], living['label'], ranked, tax, lambda name: judge.groups.get(name) not in (None, name), genera)
    for v in bare:
        before[v] = 1           # so that emptied() takes them out
        hang.here.pop(ott(living['label'][v]))
    here = lambda ids: numbers_here(ids, cat, tree, kin, groups, hang, older)
    gone = {int(o): r for r in curated('wrong_group.csv') if r['what'] == 'old' and not r['genus'] for o in r['ids'].split()}
    for i, o in here({r['catalogue'] for r in gone.values()}).items():          # an old name in a wrong place, and only this step has the species itself
        for old in (x for x, r in gone.items() if r['catalogue'] == i and o):
            living['same'][old] = o
            living['also'].setdefault(ranked[o][0], []).append(gone[old]['name'])
    with open(raw('wikidata', 'enwiki_col.csv'), encoding='utf8') as f:
        save('catalogue_numbers', here({r['col'] for r in csv.DictReader(f)}))
    rename_parts(cat.owners(set(tree.only_part)), cat, tree, living, ranked, tax, wikipedia)
    names_of_parts(living['also'], [ranked[o][0] for o in map(ott, living['label']) if o])
    with open(os.path.join(WORK, 'catalogue.tsv'), 'w', encoding='utf8') as f:
        for r in report:
            print(*r, sep='\t', file=f)

    out = emptied(living['parent'], before)
    place, order = in_order(living['parent'], out=out)
    living = dict(
        parent=[place[living['parent'][v]] if v else -1 for v in order],
        label=[living['label'][v] for v in order],
        also=living['also'],
        same=living['same'],
        **{key: {place[v]: x for v, x in living[key].items() if v not in out} for key in ('unsure', 'gone')},
        **{key: {place[v] for v in living[key] if v not in out} for key in ('added', 'crosses', 'unlisted')})
    save('living', living)
    save('taxonomy', ranked)
    log('points', len(order), 'new ones around a genus or species', len(hang.wrapped), 'groups without members', len(bare), 'of Open Tree and', len(out) - len(bare), 'that their members have left')
    out = not_again() | living['same'].keys()
    if back := [o for o in map(ott, living['label']) if o in out]:
        raise SystemExit(f'on the tree again, although another entry stands for them or they are fossils: {back}')
    tax.update((o, ranked[o]) for o in map(ott, living['label']) if o >= CATALOGUE or o and ranked[o][0] != tax[o][0])
    save('split_groups', split_groups.find(living['parent'], living['label'], tax))


if __name__ == '__main__':
    main()
