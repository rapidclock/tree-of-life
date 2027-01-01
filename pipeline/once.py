"""Each species once: for living.py.

Open Tree puts its names together from many lists. So it has thousands of species twice, under the accepted name and under an older one: Ololygon
carnevallii and Scinax carnevallii are one tree frog of Brazil. This step keeps one of them.

Who says that two names are one species? The Catalogue of Life, by the name or by the number of its record in Index Fungorum or in the World Register of
Marine Species. If it has one name for several species, then namesakes.py says which one is meant. For names that it does not know, its extended release and
NCBI, the DNA database. But if NCBI has the two as different species, then the lists disagree, and both stay.

The accepted name stays. If a study of DNA or anatomy has placed only the older name, the accepted one takes that place. If the tree does not have the
accepted name, one of the older ones stays, and the accepted one becomes its other name.

Open Tree also has about 29,000 forms and varieties of fungi without DNA, beside their own species. They are a part of it, so they go as well.

A species can also be here as a part of another one, because lists disagree about what is a species: "Canis lupus familiaris" is the dog, Canis familiaris.
Then the DNA of this part is the DNA of the species.
"""
import collections
import re

from common import curated, log, ott
from doubles import OTHER, compare, sound, stem
from lists import authors_of, described, ncbi_entries, ncbi_names
from regroup import Tree
from status import bare, plain, spelling

NEAR = ('genus', 'family', 'order', 'class')
# Inside one of these, a name can belong to only one genus, because the rules for names forbid a second one. Seaweeds of every kind were in one genus once.
ONE_CODE = {'Metazoa': 'animals', 'Archaeplastida': 'plants and seaweeds', 'Stramenopiles': 'plants and seaweeds', 'Fungi': 'fungi', 'Bacteria': 'bacteria', 'Archaea': 'archaea'}
SPECIES = ('species', 'no rank', 'no rank - terminal', 'subspecies', 'varietas', 'forma')
BINOMIAL = re.compile(r"[A-Z][a-zë-]+ (?!\S*\b(?:group|clade|alliance|series|complex|lineages?|hybrids)$)[a-zäöüßëïé'-]{2,}")


def is_species(name, rank):
    """A name of two words is a species, whatever its rank in Open Tree: some of its sources have species as subspecies, or give no rank at all."""
    return name.count(' ') == 1 and (rank == 'species' or rank in SPECIES and bool(BINOMIAL.fullmatch(name)))


class Dna:
    """What NCBI says about some names. They are found by genus and the stem of the second word, because Latin endings vary between lists.
    used: names that NCBI itself uses, not only as older ones. authors, told: who gave a name, for NCBI and for the Catalogue."""

    def __init__(self, names):
        wanted, entries = {spelling(x) for x in names}, collections.defaultdict(set)
        self.used, self.authors, self.told = set(), collections.defaultdict(list), collections.defaultdict(list)
        for i, name, kind in ncbi_names():
            if kind == 'authority':
                told = described(name)
                if told and spelling(told[0]) in wanted:
                    self.authors[spelling(told[0])].append(told[1])
            elif kind != 'type material' and name.count(' ') == 1 and spelling(name) in wanted:
                entries[spelling(name)].add(i)
                if kind == 'scientific name':
                    self.used.add(spelling(name))
        for name, some in authors_of(names).items():
            self.told[spelling(name)] += some
        whole = ncbi_entries()
        self.entries = {name: {whole(i) for i in some} for name, some in entries.items()}
        self.twice = {frozenset((spelling(r['name']), spelling(r['same_as']))) for r in curated('two_spellings.csv')}

    def apart(self, a, b, akin=True):
        """Does NCBI have them as two species? It sometimes has one species twice, because the genus changed, or in two spellings: Agaricus silvicola and
        Agaricus sylvicola. Then the second word and its author are the same. The Catalogue's authors count only if NCBI uses both names: if one is an older
        name there, then NCBI says which species it is. Other spellings are in curated/two_spellings.csv, because nearly the same word can also be another
        species of the same author. akin: are both in one family or order? If not, then the DNA is from two species, and one of them has a wrong name:
        "Myrica nagi" is the first name of a conifer, but the DNA with this name is from a fruit tree of India."""
        a, b = spelling(a), spelling(b)
        mine, theirs = self.entries.get(a), self.entries.get(b)
        if not mine or not theirs or mine & theirs or frozenset((a, b)) in self.twice:
            return False
        fit = lambda who: any(compare(x, y) not in (None, OTHER) for x in who.get(a, ()) for y in who.get(b, ()))
        return not (akin and sound(a.split(' ')[1]) == sound(b.split(' ')[1]) and (fit(self.authors) or a in self.used and b in self.used and fit(self.told)))


def each_once(parent, label, tax, judge, unsure, stands, studies, known, scattered={}, dna=Dna):
    """Returns the tree (parent, label) with each species once, the other names of what stays (name -> names), and what went: id -> id of the one that stays.

    unsure: ids that have their place from their group alone, with the reason. stands: id -> accepted name that it stands for, and is it proven? See namesakes.py.
    studies: ids that a study has placed. known: name -> in how many languages Wikipedia has a page about it.
    scattered: name -> id of the species that the tree has only as strains or subspecies, because those are not one branch.
    This also marks in `tax` that there is DNA of what stays, if there is DNA of what went."""
    tree = Tree(parent, label)
    groups, proven, called = collections.defaultdict(list), set(), {o: plain(tax[o][0]) for o in tree.here}
    for o, v in tree.here.items():
        if is_species(called[o], tax[o][1]):
            tree.kids[v] += 1           # a species stays when nothing is left in it, see Tree.leave
            x, proof = stands.get(o, (None, False))
            if x:
                groups[x].append(o)
                if proof:
                    proven.add(o)
    for o in tree.here:                 # an accepted name that only NCBI knows
        if called[o] in groups and is_species(called[o], tax[o][1]) and not stands.get(o, (None,))[0]:
            groups[called[o]].append(o)
    groups = {x: some for x, some in groups.items() if any(called[o] != x for o in some)}
    dna = dna(set(groups) | {called[o] for some in groups.values() for o in some})
    studied, inside = {tree.here[o] for o in studies if o in tree.here and o not in unsure}, collections.defaultdict(list)
    for v in range(len(parent) - 1, 0, -1):
        inside[parent[v]].append(v)
        if v in studied:                # a species with subspecies is studied if one of them is
            studied.add(parent[v])

    def around(o):
        out = set()
        while o:
            if tax[o][1] in NEAR:
                out.add(o)
            o = tax[o][4]
        return out

    def code(o):
        while o and tax[o][0] not in ONE_CODE:
            o = tax[o][4]
        return ONE_CODE[tax[o][0]] if o else None

    def one_kind(a, b):
        """Can it be one organism? Unrelated ones sometimes share a name, such as an animal and a plant."""
        return a in proven and b in proven or bool(around(a) & around(b)) or code(a) == code(b) is not None

    def give(a, b):
        """What point a holds, such as subspecies, goes to point b."""
        for c in [c for c in inside[a] if c != b and tree.parent[c] == a and c not in tree.out]:
            tree.move(c, b)
            inside[b].append(c)

    def replace(o, by):
        """The species `by` gets the place of o, and what it holds."""
        at, to = tree.here[by], tree.here.pop(o)
        give(at, to)
        tree.take_out(at)
        tree.label[to], tree.here[by] = tree.label[at], to
        unsure.pop(by, None)

    also, went, count = {}, {}, collections.Counter()
    for x in [x for x in groups if x in scattered and not any(called[o] == x for o in groups[x])]:
        for o in groups.pop(x):             # parts of it are on the tree, and this is one more: one with DNA stays as it is
            if not tax[o][2] and tree.here[o] not in studied:
                also.setdefault(x, []).append(tax[o][0])
                went[o] = scattered[x]
                tree.take_out(tree.here[o])
                count['taken out: the accepted name is here in parts'] += 1
    for x, some in groups.items():
        def order(o):
            name = called[o]
            return -known.get(name, 0), not tax[o][2], tree.here[o] not in studied, stem(name.split(' ')[1]) != stem(x.split(' ')[1]), judge.only_part(name), name, o
        right, old = [o for o in some if called[o] == x], sorted((o for o in some if called[o] != x), key=order)
        sets = [[o] for o in right]
        for o in old:
            kin = [s for s in sets if one_kind(o, s[0])]
            settled = stands[o][1] == 'by hand'          # NCBI may have this name for another species
            fit = next((s for s in kin if settled and called[s[0]] == x or not any(dna.apart(called[o], called[a], bool(around(o) & around(a))) for a in s)), None)
            if fit:
                fit.append(o)
            else:
                sets.append([o])
                count['stay apart: two species for NCBI'] += bool(kin)
        for s in sets:
            first, used = s[0], lambda o: (spelling(called[o]) in dna.used, known.get(called[o], 0) > 0)
            for o in s[1:] if called[first] == x else ():
                # Some lists in the Catalogue are old. Another name stays if NCBI and Wikipedia use it, and not the accepted one. If only other lists
                # know that the two are one species, the Catalogue may not know the newer name yet: then it is enough that one of them uses it.
                weak = called[o] in judge.more and called[o] not in judge.unclear and o not in proven
                if used(o) != used(first) and all(a >= b for a, b in zip(used(o), used(first))) and (weak or used(o) == (True, True) and used(first) == (False, False)):
                    first = o
            name, rest = tax[first][0], [o for o in s if o != first]
            names = [tax[o][0] for o in rest] + [judge.crosses.get(x, x)] * (not right)
            if names:
                also[name] = list(dict.fromkeys([*also.get(name, ()), *(n for n in names if n != name)]))
            if not rest:
                continue
            at = tree.here[first]
            place = next((o for o in rest if tree.inside(at, tree.here[o])), None) or (None if at in studied else next((o for o in rest if tree.here[o] in studied), None))
            if place:
                replace(place, first)
                at = tree.here[first]
                count['get the place that a study gave to another name'] += 1
            for o in rest:
                if o != place:
                    give(tree.here[o], at)
                    tree.take_out(tree.here[o])
                unsure.pop(o, None)
                went[o] = first
            count['taken out: the accepted name is here' if called[first] == x else 'taken out: the newer name is here' if right else 'taken out: another older name is here'] += len(rest)
            if any(tax[o][2] for o in rest):
                tax[first] = tax[first][:2] + (True,) + tax[first][3:]

    names, older = {called[o]: o for o in tree.here if is_species(called[o], tax[o][1])}, {plain(x): plain(name) for name, some in also.items() for x in some}
    on_tree = lambda x: names.get(x) or names.get(older.get(x))        # id of an accepted species, or of the older name that stands for it here

    def add_names(o, more):
        also[tax[o][0]] = list(dict.fromkeys([*also.get(tax[o][0], ()), *(n for n in more if n != tax[o][0])]))

    for o, v in list(tree.here.items()):
        words = tax[o][0].split(' ')
        noted = tax[o][1] == 'species' and len(words) == 3 and words[2].isalpha() and words[2] not in ('x', words[1])           # "Clitocybe dunensis int"
        if (noted or len(words) > 2 and tax[o][1] == 'no rank - terminal') and not tax[o][2] and not tree.kids[v]:              # "Peltigera horizontalis f. zopfii"
            whole = ' '.join(words[:2])
            stays = next(filter(None, map(on_tree, (judge.lower.get(bare(tax[o][0])), whole, *judge.current(whole)))), None)
            if stays and one_kind(o, stays):
                went[o] = stays
                tree.take_out(v)
                count['taken out: a form or variety of a species that is here'] += 1

    # A name of several species, and nothing tells which one it is here. If all of them are on the tree, then this one is there twice.
    for o, v in list(tree.here.items()):
        some = judge.unclear.get(called[o], ()) if stands.get(o, (None,))[0] is None else ()
        if some and not tax[o][2] and v not in studied and tree.kids[v] == 1 and tax[o][0] not in also and is_species(called[o], tax[o][1]):
            here = {on_tree(x) for x, _ in some}
            if None not in here and o not in here and any(one_kind(o, a) for a in here):
                here = sorted((a for a in here if one_kind(o, a)), key=lambda a: (stem(called[a].split(' ')[1]) != stem(called[o].split(' ')[1]), called[a]))
                for a in here:
                    add_names(a, [tax[o][0]])
                went[o] = here[0]
                tree.take_out(v)
                count['taken out: a name of several species that are all here'] += 1

    def in_species(v):
        while (v := tree.parent[v]) > 0:
            o = ott(tree.label[v])
            if o and is_species(called[o], tax[o][1]):
                return True
        return False

    parts, word = collections.defaultdict(list), lambda name: stem(bare(name).split(' ')[-1])
    for o in tree.here:
        x = judge.lower.get(bare(tax[o][0])) if tax[o][2] and not is_species(called[o], tax[o][1]) else None
        if x:
            a = tax[o][4]
            while a and not is_species(plain(tax[a][0]), tax[a][1]):
                a = tax[a][4]
            whole = plain(tax[a][0]) if a else ''
            if x != whole and x not in judge.current(whole):
                parts[x].append(o)
    for x, some in parts.items():
        stays = on_tree(x)
        if not stays or tax[stays][2] or not one_kind(stays, some[0]):          # NCBI has DNA of both: two species
            continue
        own = [o for o in some if word(tax[o][0]) == word(x)]
        if called[stays] == x:
            for o in own:
                v = tree.here[o]
                tree.kids[v] += 1
                if v in studied and tree.here[stays] not in studied and not in_species(v):
                    replace(o, stays)
                else:
                    give(v, tree.here[stays])
                    tree.take_out(v)
                went[o] = stays
                add_names(stays, [tax[o][0]])
                count['taken out: part of another species, and it is here as a species'] += 1
            if own:
                tax[stays] = tax[stays][:2] + (True,) + tax[stays][3:]
        elif tree.here[stays] not in studied:
            best = next((o for o in some if word(tax[o][0]) == word(called[stays])), own[0] if own else None)
            if best:
                give(tree.here[stays], tree.here[best])
                tree.take_out(tree.here[stays])
                went[stays] = best
                more = also.pop(tax[stays][0], [])
                add_names(own[0] if own else best, [n for n in more if plain(n) == x])
                add_names(best, [*(n for n in more if plain(n) != x), tax[stays][0]])
                count['taken out: it is here as a part of another species, with DNA'] += 1
    for o in went:
        while went[o] in went:
            went[o] = went[went[o]]
    log('each species once', dict(count), 'species with other names', len(also))
    return *tree.in_order(), also, went
