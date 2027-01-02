"""Which pictures of Wikidata belong on which page?

Anyone can give an entry of Wikidata a picture, and about one in a hundred shows another organism: the entry of the seabird Pelagornis sandersi had a picture of
Pelagornis miocaenus. Two things tell what a picture shows: the name of its file, and what Wikimedia Commons says in its structured data ("depicts")."""
import re
from bisect import bisect_right
from os.path import commonprefix

from common import curated
from doubles import nearly, same_word
from lists import older_names
from status import plain

# Files that do not show the organism, such as maps of where it lives. A PDF is kept: many are a single photo or a plate, such as the pressed plants of two herbaria in Brazil and
# the fossil insects that Nicolas Théobald described in 1937. Whole books come from the Internet Archive ("IA").
NOT_A_PICTURE = re.compile(r'\b(map|range|distribution|verbreitung|carte|mapa|areal|locator|logo|icon|cladogram|phylogen\w*|tree of life|floral diagram|chart|graph|stamp|coat of arms|protologue)\b'
                           r'|(range|dist|river)map|\b(distribuzione|distribución)\b|\barea\.(png|svg|gif)$|\bhost tree\b|\(IA .*pdf$|\.(djvu|webm|ogv|ogg|wav|stl|mid|flac)$', re.I)
# The same words with another meaning: Northern Map Turtle, a mountain range, "Icon. Pl." (a book of plates), and the name of a journal.
OTHERWISE = re.compile(r'\bmap[ -](turtle|butterfly|wing|form)\b|\bmanipur map\b|\brange\b(?!( map)?\.(png|svg|gif)$)|\bserv\. carte\b|\bcarte blanche\b|\bicon[. -]+(pl|orchid|mycol)\b|\bphylogen\. evol\b', re.I)
# A photo or a drawing of the whole organism says more than these.
SECOND_CHOICE = re.compile(r'\bdiagram\b|\bsize comparison\b|\.pdf$', re.I)
CLOSE = {'superfamily', 'family', 'subfamily', 'tribe', 'subtribe', 'genus', 'subgenus'}
LIKE_A_GENUS = {'genus', 'subgenus', 'section', 'subsection', 'species group', 'species subgroup'}
KINGDOMS = {'Metazoa', 'Fungi', 'Chloroplastida', 'Rhodophyta', 'Bacteria', 'Archaea'}


def is_picture(file):
    """Can a file of Wikimedia Commons show the organism, going by its name?"""
    return not NOT_A_PICTURE.search(OTHERWISE.sub(' ', file.replace('_', ' ')))


def names_it(file, names):
    """Does the name of a file have one of these names? The picture of the genus Turanoceratops is "Turanoceratops tardabilis life restoration.jpg", so it shows this species."""
    words = [re.findall(r'[^\W\d_]+', text.lower()) for text in (file, *names)]
    return any(words[0][k:k + len(n) - 1] == n[:-1] and same_word(words[0][k + len(n) - 1], n[-1]) if len(n) > 1 else words[0][k] == n[0] for n in words[1:] if n for k in range(len(words[0]) - len(n) + 1))


def moved(file, names):
    """Does it have the second word of a species after another genus? "Psittacus violaceus.jpg" is Amazona violacea, and "Aratinga chloroptera maugei.jpg" is Psittacara maugei."""
    words = re.findall(r'[^\W\d_]+(?:-[^\W\d_]+)*', file.replace('_', ' '))
    return any(one[0].isupper() and len(one) > 3 and word.islower() and len(word) > 4 and same_word(word, second(name))
               for name in names if second(name) for k, one in enumerate(words) for word in words[k + 1:k + 3])


def first(files):
    """One of some pictures. A pressed plant, another scan or a diagram only if there is nothing else."""
    return min(files, key=lambda file: (bool(SECOND_CHOICE.search(file.replace('_', ' '))), file))


def second(name):
    """The second word of the name of a species, also behind a subgenus: Chrysolina (Fastuolina) fastuosa. Bombus (Cullumanobombus) is a group of bumblebees."""
    name = re.sub(r' \([^)]*\)(?= [a-z])', '', name)
    return name.split()[1] if ' ' in name and ' (' not in name else None


class Pictures:
    """The pictures of all entries, and how sure it is that one shows the organism of a point."""

    def __init__(self, items, points):
        self.items, self.points, self.near, self.words = items, points, {}, {}
        self.by_hand = {(r['organism'], r['file'].replace('_', ' ')): r['right'] for r in curated('pictures_checked.csv')}
        self.chosen = {name: file for (name, file), right in reversed(self.by_hand.items()) if right == 'yes'}
        entries = {*items.pictures, *(i for shown in items.shows.values() for i in shown)}
        found = older_names({plain(name) for i in entries for name in items.names.get(i, ()) if second(name)})
        self.today = {name: {now for now, _, sure in some if sure} for name, some in found.items()}         # older name -> name of today, for the Catalogue of Life

    def best(self, entries, p, names, around=None):
        """The best picture of some entries about the same organism, as (entry, file). names: of the organism, the one of today first. around: the entry of a larger
        group that has only this one point, if none of the others has a picture. A picture that was chosen by hand comes first, and no entry has to have it. A pressed
        plant, another scan or a diagram has to wait until no entry has anything else."""
        if chosen := self.picked(p, names):
            return None, chosen
        group = self.items.names.get(around, ())
        for some, called, fits in ((entries, names, lambda file: True), ((around,), group, lambda file: self.near_enough(file, p, names, group))):
            found = [(bool(SECOND_CHOICE.search(file.replace('_', ' '))), k, sure == 1 and self.no_name(file, called), file, i)
                     for k, i in enumerate(some) for file in self.items.pictures.get(i, ()) if (sure := self.sure(file, p, called)) and fits(file)]
            if found:
                return min(found)[:2:-1]
        return None

    def near_enough(self, file, p, names, group):
        """Can the picture of a larger group go onto the page of its only member here? If it shows another one, then only if that is a species of the same genus: the
        page says that it can be one. Gorgosaurus is at the entry of the genus Albertosaurus, which was refused by hand."""
        return self.sure(file, p, names) > 0 or self.told(file, p, names) is None and bool(second(names[0])) and names[0].split()[0] in group

    def picked(self, p, names):
        """The picture that was chosen by hand for an organism, if there is one."""
        return next((self.chosen[organism] for organism in (self.points.id[p], *names[:1]) if organism in self.chosen), None)

    def told(self, file, p, names):
        """What was decided by hand: does this file show this organism? "yes", "no", or "genus": it can be any species of its genus. None: nothing. A row can have its name,
        its id, or * for every organism."""
        file = file.replace('_', ' ')
        return next((self.by_hand[organism, file] for organism in (self.points.id[p], *names[:1], '*') if (organism, file) in self.by_hand), None)

    def no_name(self, file, names):
        """Is not even the genus of a species known? "James A. Jensen.jpg" at the entry of the dinosaur Supersaurus vivianae is a portrait of the man who found it."""
        genera = {n.split()[0] for n in names if second(n)}
        return bool(genera) and not names_it(file, genera) and not any(genera & set(self.items.names.get(i, ())) for i in self.items.shows.get(file, ()))

    def sure(self, file, p, names):
        """2: the picture shows this organism. 1: nothing says what it shows. 0: it shows another one."""
        if not names:
            return 1
        told = self.told(file, p, names)
        if told:
            return {'yes': 2, 'genus': 1, 'no': 0}[told]
        if self.of_a_namesake(file, p, names):
            return 0
        shown = [i for i in self.items.shows.get(file, ()) if i in self.items.names]
        return (self.sure_species if second(names[0]) else self.sure_group)(file, shown, p, names)

    def sure_species(self, file, shown, p, names):
        if any(self.same(i, names) for i in shown):
            return 2
        others = [i for i in shown if not self.contains(i, p, names)]
        if any(self.contains(i, p, names) for i in shown):
            others = [i for i in others if any(map(second, self.items.names[i]))]           # lists put a group into different larger groups
        if names_it(file, names) or moved(file, names):
            # If the name of the file and Commons name two near relatives, then somebody has found out that one of the two is wrong.
            return 0 if any(self.close(i, p, names) and any(map(second, self.items.names[i])) and not self.part_in(file, i, names) for i in others) else 2
        return 0 if any(not self.under_it(i, file, p, names) for i in others) or any(self.another(name, p, names) for name in self.in_file(file, p, names)) else 1

    def part_in(self, file, i, names):
        """Aratinga chloroptera is in "Aratinga chloroptera maugei.jpg", which shows Psittacara maugei."""
        return any(names_it(file, [f'{name} {second(own)}']) for name in self.items.names[i] for own in names if second(name) and second(own))

    def sure_group(self, file, shown, p, names):
        found = [self.belongs(name, i, p, names) for i in shown if not self.under_it(i, file, p, names) for name in self.items.names[i]] + [self.belongs(name, None, p, names) for name in self.in_file(file, p, names)]
        if True in found:
            return 2
        return 0 if False in found else 2 if names_it(file, names) else 1

    def called(self, name):
        """The same species under other names: without the sign of a cross, and the name of today."""
        return {name, plain(name), *self.today.get(plain(name), ())}

    def one_species(self, name, names):
        """Is this another name of the same species? The same second word in another genus is an older or a newer name. A name that no list has can be a spelling mistake."""
        ours = {x for n in names for x in self.called(n)}
        if self.called(name) & ours or any(name.startswith(f'{n} ') for n in names):
            return True
        last, unknown = name.split()[-1], plain(name) not in self.today and not self.places(name)
        return any(second(n) and (same_word(n.split()[-1], last) or unknown and n.split()[0] == name.split()[0] and nearly(n.split()[-1], last)) for n in names)

    def same(self, i, names):
        """Is an entry about this species, or about a part of it?"""
        return any(second(name) and self.one_species(name, names) for name in self.items.names[i])

    def belongs(self, name, i, p, names):
        """Is this organism a member of a group? None: it is not known. i: its entry. Lists put many animals into different groups, and a picture of Coccosteus is right for
        the Brachythoraci even if our tree has it beside them. So only another genus, or another group of the same rank, is a no."""
        now = self.today.get(plain(name)) or {name}
        spots = {q for n in (name, *now) for q in self.places(n)} if second(name) else {q for q, _ in self.points.groups.get(name, ())}
        around = [*((n, rank) for q in spots for n, rank in self.points.around(q)), *((n, self.rank_of(n)) for n in (self.items.around(i) if i else ()))]
        if name in names or any(q == p or self.inside(q, p) for q in spots) or any(n in names for n, _ in around):
            return True
        genera = {n.split()[0] for n in (*now, *(self.points.name[q] for q in spots)) if n}
        rank = self.rank_here(p, names[0])
        if rank in LIKE_A_GENUS:
            if genera & {names[0].split()[0], *self.genus_around(p)}:
                return True if rank == 'genus' else None
            if second(name) and any(same_word(second(name), word) for word in self.members(p)):
                return True                                     # Ichthyosaurus tenuirostris is an older name of Leptonectes tenuirostris
            return False if second(name) or spots and not any(self.inside(p, q) for q in spots) else None
        if any(len(commonprefix((genus, names[0]))) >= max(4, len(genus) - 2) for genus in genera):
            return True                                         # the group has its name from this genus
        return False if rank and any(r == rank for _, r in around) else None

    def members(self, p):
        """The second words of all species of a genus."""
        if p not in self.words:
            last = bisect_right(self.points.number, self.points.last[p])
            self.words[p] = {second(n) for q in range(p, last) for n in (self.points.name[q], *self.points.older[q]) if second(n)}
        return self.words[p]

    def rank_here(self, p, name):
        """The rank of a group. A species that is the only member of its genus here stands for the genus too."""
        own = self.points.name[p]
        return self.points.nearly[p][0][1] if not own else self.points.rank[p] if name == own else 'genus' if own.startswith(f'{name} ') else self.rank_of(name)

    def rank_of(self, name):
        found = {rank for _, rank in self.points.groups.get(name, ())}
        return found.pop() if len(found) == 1 else None

    def genus_around(self, p):
        """The genus of a subgenus or a section."""
        while p >= 0:
            yield from (name for name, rank in self.points.titles(p) if rank == 'genus')
            p = self.points.up[p]

    def contains(self, i, p, names):
        """Is an entry about a larger group with this organism? Then it does not tell which member the picture shows. Nothing is known about groups that are not on the tree."""
        groups = [name for name in self.items.names[i] if not second(name)]
        return any(q == p or self.inside(p, q) for name in self.items.names[i] for q in self.places(name)) or \
            any(name not in self.points.groups or name in {n.split()[0] for n in names} or any(self.inside(p, q) for q, _ in self.points.groups[name]) for name in groups) or \
            any(set(groups) & self.items.around(j) for j in self.items.called.get(names[0], ()))

    def close(self, i, p, names):
        """Is an entry about a near relative, of the same family or genus?"""
        if p not in self.near:
            self.near[p] = {name for name, rank in self.points.around(p) if rank in CLOSE}
        return bool((self.near[p] | {n.split()[0] for n in names}) & (self.items.around(i) | {name.split()[0] for name in self.items.names[i]}))

    def under_it(self, i, file, p, names):
        """Is an entry about what the organism can sit or grow on? The plates of John Curtis show each insect with a plant, and Commons names only the plant. If the file
        has the name of the plant as well, then it is a picture of the plant alone."""
        return self.apart(self.items.around(i) | set(self.items.names[i]), p, names) and not names_it(file, self.items.names[i])

    def apart(self, around, p, names):
        """Are these the groups around an organism of another kingdom?"""
        ours = KINGDOMS & {*names, *(name for name, _ in self.points.around(p))}
        return bool(ours and KINGDOMS & around and not ours & around)

    def species_in(self, file, p, names):
        """The names of species on the tree that are in the name of a file, and if all of them are in another kingdom."""
        words = re.findall(r'[^\W\d_]+(?:-[^\W\d_]+)*', file.replace('_', ' '))
        found = [f'{one.capitalize()} {two.lower()}' for one, two in zip(words, words[1:]) if one.capitalize() in self.points.groups]
        return [(name, all(self.apart({n for n, _ in self.points.around(q)}, p, names) for q in spots)) for name in found if (spots := self.places(name))]

    def in_file(self, file, p, names):
        """Without those of another kingdom: a fungus that lives on a tree is in "Prunus cerasus sick 03.jpg"."""
        return [name for name, apart in self.species_in(file, p, names) if not apart]

    def of_a_namesake(self, file, p, names):
        """A genus of animals can have the name of a genus of plants or fungi: the butterflies Perrotia have a picture of the fungus Perrotia flammea."""
        return any(apart and name.split()[0] == n.split()[0] for name, apart in self.species_in(file, p, names) for n in names if n)

    def another(self, name, p, names):
        """Is this the name of another species, and not of a part of this one or of a group around it?"""
        return not any(q == p or self.inside(q, p) or self.inside(p, q) for q in self.places(name)) and not self.one_species(name, names)

    def places(self, name):
        """The points that have this name or had it."""
        now, before = self.points.index().get(plain(name), ((), ()))
        return {*now, *before}

    def inside(self, q, p):
        return self.points.number[p] < self.points.number[q] <= self.points.last[p]
