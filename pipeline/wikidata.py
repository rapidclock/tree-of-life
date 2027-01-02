"""Finds the Wikidata item of each point, for its picture and for the check of its Wikipedia article.

Equal names are the danger here: a snail and a fig are both called Ficus variegata. So an item counts only if its
scientific name is the point's name or one of its former names, and if Wikidata and our tree also agree on a larger group
around it. How large that group may be depends on the kind of name, see enough().
"""
import csv
import re
import urllib.parse
from collections import Counter
from itertools import chain

from common import log, raw
from doubles import same_word
from pictures import is_picture

SAME = {'Animalia': 'Metazoa', 'Plantae': 'Archaeplastida', 'Viridiplantae': 'Chloroplastida', 'Eucaryota': 'Eukaryota'}
WIDE = {'kingdom', 'domain', 'superphylum', 'subkingdom', 'infrakingdom', 'wide'}       # shared by organisms that have nothing else in common. wide: see shared()
MIDDLE = {'phylum', 'subphylum', 'infraphylum', 'superclass', 'class', 'subclass', 'infraclass', 'superorder', 'cohort'}
LARGE = {'superfamily', 'family', 'order', 'suborder', 'infraorder', 'superorder', 'subclass', 'class', 'infraclass', 'subphylum', 'phylum', 'superphylum'}


def enough(common, linked, own, name, rank):
    """Is this shared group proof that two equal names mean the same organism? common: its rank, or None.

    An order or anything smaller always is. A class or phylum is, if the item is linked to the point's own id, if the name
    is the present name of a species (the rules of naming forbid two equal ones among all animals or among all plants), or
    for families and larger groups. Nothing larger is, except for bacteria and archaea, whose larger groups were all renamed."""
    if common is None or common in WIDE and common != 'domain':
        return False
    if common == 'domain':
        return own and ' ' in name
    if common in MIDDLE:
        return linked or own and (' ' in name or rank in LARGE)
    return True


def rows(name):
    with open(raw('items', name + '.csv'), encoding='utf8', newline='') as f:
        reader = csv.reader(f)
        next(reader)
        yield from reader


def item(address):
    return int(address.rsplit('/Q', 1)[1])


def put(where, key, value):
    """Most keys have one value, and a set for each of four million of them would not fit into memory. So: a tuple."""
    where[key] = (*where.get(key, ()), value)


class Items:
    def __init__(self):
        self.linked, self.names, self.called, self.up, self.pictures, self.shows, self.inat, self.above = {}, {}, {}, {}, {}, {}, {}, {}
        for letter, table in (('o', 'ott'), ('p', 'pbdb'), ('c', 'col')):
            for i, value in rows(table):
                put(self.linked, letter + value, item(i))           # our id -> items
        for i, name in rows('name'):
            put(self.names, item(i), name)
            put(self.called, name, item(i))
        for i, parent in rows('parent'):
            if '/Q' in parent:
                put(self.up, item(i), item(parent))
        for i, address in rows('image'):
            name = urllib.parse.unquote(address.rsplit('/', 1)[1])
            if is_picture(name):
                put(self.pictures, item(i), name)
        for address, i in rows('shown'):                               # what Wikimedia Commons says about a picture
            if '/Q' in i:
                put(self.shows, urllib.parse.unquote(address.rsplit('/', 1)[1]), item(i))
        for i, value in rows('inat'):
            put(self.inat, item(i), value)
        self.titles = {item(i): title for i, title in rows('title')}
        self.simple = {item(i): title for i, title in rows('simple')}

    def groups(self, i):
        """Names of an item and of all groups that contain it."""
        if i not in self.above:
            seen, todo = {i}, list(self.up.get(i, ()))
            while todo:
                j = todo.pop()
                if j not in seen:
                    seen.add(j)
                    todo += self.up.get(j, ())
            self.above[i] = frozenset(SAME.get(n, n) for j in seen for n in self.names.get(j, ()))
        return self.above[i]

    def around(self, i):
        """Names of all groups that contain an item. Brothers share their parents' answer."""
        up = self.up.get(i, ())
        return self.groups(up[0]) if len(up) == 1 else frozenset().union(*map(self.groups, up))


# Groups that exclude each other. If our tree and Wikidata put a name into two different ones of a line, it means two different organisms.
APART = [{'Metazoa', 'Fungi', 'Chloroplastida', 'Rhodophyta', 'Bacteria', 'Archaea'},
         {'Arthropoda', 'Chordata', 'Mollusca', 'Annelida', 'Cnidaria', 'Echinodermata', 'Porifera', 'Nematoda', 'Platyhelminthes', 'Bryozoa', 'Brachiopoda', 'Nemertea', 'Chaetognatha', 'Hemichordata', 'Ctenophora', 'Tardigrada',
          'Foraminifera', 'Ciliophora', 'Ascomycota', 'Basidiomycota', 'Tracheophyta', 'Bryophyta', 'Marchantiophyta'},
         {'Insecta', 'Arachnida', 'Malacostraca', 'Copepoda', 'Ostracoda', 'Thecostraca', 'Branchiopoda', 'Trilobita', 'Diplopoda', 'Chilopoda', 'Aves', 'Mammalia', 'Amphibia', 'Actinopterygii', 'Chondrichthyes', 'Squamata', 'Gastropoda',
          'Bivalvia', 'Cephalopoda', 'Echinoidea', 'Asteroidea', 'Ophiuroidea', 'Holothuroidea', 'Crinoidea', 'Polypodiopsida', 'Magnoliopsida'},
         {'Coleoptera', 'Lepidoptera', 'Diptera', 'Hymenoptera', 'Hemiptera', 'Orthoptera', 'Odonata', 'Trichoptera', 'Araneae', 'Rodentia', 'Chiroptera', 'Primates', 'Carnivora', 'Passeriformes', 'Asterales', 'Poales', 'Fabales', 'Asparagales', 'Lamiales', 'Rosales'}]


def conflict(points, p, around):
    ours = {name for name, _ in points.around(p)} | set(points.names(p))
    return any(ours & line and around & line and not ours & around & line for line in APART)


def shared(points, p, around):
    """Rank of the smallest group above the genus that contains both. Many groups have no rank. 'wide' stands for those that hold a whole phylum: a moth and a
    mushroom are both in the Opisthokonta."""
    for name, rank in points.around(p):
        if name in around and name not in points.names(p):
            return 'kingdom' if name in ('Eukaryota', 'Life') else 'wide' if name in points.wide else rank
    return None


def elsewhere(points, p, around):
    """Is an entry of Wikidata about a living plant of another group? Gaussia is a palm, and a fossil of the time before the dinosaurs. Lists do not agree where
    the first seed plants belong, so only groups with living members count."""
    q = points.up[p]
    while q > 0 and not points.name[q]:
        q = points.up[q]
    ours = {name for name, _ in points.around(p)}
    return any(rank in LARGE and points.tips[i] > points.gone[i] and not points.number[q] <= points.number[i] <= points.last[q]
               for name in around - ours for i, rank in points.groups.get(name, ()))


def same_organism(points, p, names, rank, linked, theirs, around, former=False):
    """Is an entry of Wikidata about this point? names: of the point, theirs and around: of the entry and of all groups around it. former: it has a former name that
    no other point has or had, which counts like the name of today. Also returns the rank of the smallest group that both have."""
    common, now = shared(points, p, around), names[0] in theirs or former
    sure = enough(common, linked, now, names[0], rank)
    if not sure and now and not linked and common == 'wide':
        # Lists do not agree about the first animals, and some of these groups are not much smaller themselves. So the name is enough, if nothing speaks against it.
        fossil = points.id[p].startswith('p') and ' ' not in names[0] and rank not in LARGE and 'Archaeplastida' in around
        sure = not (fossil and elsewhere(points, p, around) or conflict(points, p, around | theirs))
    elif sure and common in ('', 'unranked clade') or not sure and now and linked:
        sure = not conflict(points, p, around | theirs)
    return sure, common


def present(points, p):
    """The names that a point has today. The fossil database writes a part of a genus as Epitonium (Acrilla), others as Acrilla."""
    name = points.name[p] or next((n for n, _ in points.nearly[p]), '')
    return {name, *re.findall(r'^[A-Z][a-z-]+ \(([A-Z][a-z-]+)\)$', name), re.sub(r' \([A-Z][a-z-]+\)(?= [a-z])', '', name)}


def extinct(points, p):
    return points.gone[p] == points.tips[p]


def about(items, i):
    """The names of an entry, and the title of its article: Wikipedia has Agaricus silvicola, the entry says Agaricus sylvicola, and the tree has both."""
    return {*items.names.get(i, ()), *([items.titles[i].partition(' (')[0]] if i in items.titles else [])}


def keepers(points, items, own):
    """Entry -> the point that it is about: the one that has its article in the tree files, see names.py, or else the one that has its name today. If there are
    two, a living one."""
    owner, out = {title: i for i, title in items.titles.items()}, {}
    first = ((p, owner.get(points.page[p].replace('_', ' '))) for p in range(points.count) if points.page[p])
    for p, i in chain(first, ((p, i) for p, i in own.items() if not present(points, p).isdisjoint(about(items, i)))):
        if i is not None and (i not in out or extinct(points, out[i]) and not extinct(points, p)):
            out[i] = p
    return out


def taken(points, items, p, i, keeper, more=False):
    """Does an entry belong to another point? Names are given twice by mistake, and then the younger organism gets a new one: a fossil fig was called Ficus
    auriculata, like a living one, and is Ficus subtruncata now. So a former name does not count if something else here has it today. And if a fossil still has the
    name of a living species, then nobody has seen it yet, and the entry is about the living one. more: is it one more entry of a point that has its own? Then the
    name of today does not count either: the worms Acanthocephala have the name of a genus of bugs."""
    q = keeper.get(i, p)
    if q == p or not any(n.count(' ') == m.count(' ') for n in present(points, p) for m in about(items, i)):      # or about its genus
        return False
    if more:
        return True
    mine = points.page[p] and points.page[p].replace('_', ' ') == items.titles.get(i) or not present(points, p).isdisjoint(about(items, i))
    return not mine or points.rank[p] == 'species' and extinct(points, p) and not extinct(points, q)


# A name that can be right, and what follows the name of a species or a genus if the entry is about a part of it: a word, or its rank and a word.
NAME = re.compile(r'([×xX+] ?)?["“]?[A-Z][a-zë-]+')
PART = re.compile(r'((subsp|ssp|var|f|fo|forma|sect|subsect|subg|subgen|ser|cv|nothosubsp|nothovar|f\. ?sp|pv|bv|biovar|serovar|variant)\.? )?[a-z×][a-zë-]+')


def of_another(names, other):
    """Is an entry about a larger group than the organism, or about a part of it? names: of the organism, the one of today first. other: the name of the entry.
    Many entries have a name with another number of words that stands for the same organism: Canis lupus rufus is the red wolf, Canis rufus. So a part has to begin
    with the whole name (Auxis rochei rochei), and a larger group is the beginning of it or a single word. Some are no names at all, because anyone can change them."""
    if not names[0] or other in names or not NAME.match(other):
        return False
    ours, theirs = ([w.strip('()') for w in n.split()] for n in (names[0], other))
    for name in names:
        if name.startswith(f'{other} '):
            return True
        if other.startswith(f'{name} '):
            return bool(PART.fullmatch(other[len(name) + 1:]))              # and not the author: Umbilicus luteus (Huds.)
        if len(ours) == len(theirs) or same_word(ours[-1], theirs[-1]):
            return False
    return len(theirs) == 1 or bool(re.search(r' (sect|subsect|subg|subgen|ser)\. ', other))


def given_twice(points):
    """All names that two points have, today or formerly."""
    seen, twice = set(), set()
    for p in range(points.count):
        for n in {points.name[p], *points.older[p], *(n for n, _ in points.also[p])}:
            (twice if n in seen else seen).add(n)
    return twice


def match(points):
    """Three lists. Position -> item for the point itself, and for a larger group that has only this one point, such as the genus of a species without close
    relatives. Position -> other items of the point, the best one first: Wikidata has an item for each name, and the one of a new name is often empty, while the
    picture of the camphor tree is still at Cinnamomum camphora. Also what was refused, and which point has the name of an item today."""
    items, own, wider, more, count, refused, several = Items(), {}, {}, {}, Counter(), [], given_twice(points)
    log('Wikidata read')

    def choose(p, names, found, without=lambda i: False):
        linked = items.linked.get(points.id[p], ()) if points.id[p] else ()
        rank = points.rank[p] if points.name[p] else next((r for _, r in points.nearly[p]), '')
        # A former name is enough for more items only if it is the name of a species, and of no other one here, and not of a part of it. Names of genera are often
        # given twice, and so are those in the fossil database: Strombus fragilis is an older name of a fossil, and of a living snail.
        safe = bool(names) and ' ' in names[0] and not (points.id[p] or '').startswith('p')
        choices = []
        for i in {*linked, *(j for n in names for j in items.called.get(n, ()))} if names else ():
            theirs = items.names.get(i, ())
            if not set(theirs) & set(names):
                count['another name'] += found is own
                continue
            alike = names[0] in theirs or safe and any(n not in several and n.count(' ') == names[0].count(' ') for n in theirs if n in names)
            sure, common = same_organism(points, p, names, rank, i in linked, set(theirs), items.around(i), alike)
            if sure and not without(i):
                near = common is not None and common not in MIDDLE | WIDE
                choices.append((names[0] in theirs, i in linked, near, i in items.titles, i in items.pictures, -i, alike, i))
            elif not sure:
                count[f'too little in common: {common or "nothing"}'] += 1
                if i in items.titles or i in items.pictures:
                    refused.append((p, i, common))
        if choices:
            first, *others = sorted(choices, reverse=True)
            found[p] = first[-1]
            if found is own:
                more[p] = [i for *_, alike, i in others if alike]

    for p in range(points.count):
        choose(p, [points.name[p], *points.older[p]] if points.name[p] else points.names(p), own)
        choose(p, [n for n, _ in points.also[p]], wider)
    keeper = keepers(points, items, own)
    lost = [p for p, i in own.items() if taken(points, items, p, i, keeper)]
    for p in lost:
        del own[p]
        choose(p, [points.name[p], *points.older[p]] if points.name[p] else points.names(p), own, lambda i: taken(points, items, p, i, keeper))
    more = {p: some for p, others in more.items() if (some := [i for i in others if not taken(points, items, p, i, keeper, True)])}
    log('Wikidata', len(own), 'points found,', len(more), 'of them with items of other names as well,', len(wider), 'groups with one point,', dict(count.most_common()))
    log(len(lost), 'points had an entry that belongs to another one,', sum(p in own for p in lost), 'of them have one of their own')
    return items, own, more, wider, refused, keeper
