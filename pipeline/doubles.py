"""Is a species on the tree already, under another name?

Species are moved to another genus now and then, and lists do not spell every name in the same way. These rules compare a
species with names on the tree that the Catalogue of Life does not know. They look at the second word of the name, which
stays with a species for good apart from its Latin ending, and at the people who first described it.
"""
import collections
import difflib
import re
import unicodedata

ENDING = re.compile(r'(?:(?<=.{3})(?:orum|arum|us|um|is|os|on|ae|ii|a|e|i))$')


def stem(word):
    """The second word of a name without its Latin ending, which changes with the genus: castaneus and castanea, niger and nigra, acer and acris."""
    return re.sub(r'(?<=..)er$', 'r', ENDING.sub('', word))


SAME, MAYBE, OTHER = 'same', 'maybe', 'other'
LETTERS = str.maketrans({'ø': 'o', 'ł': 'l', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i'})
# Small words and titles between the names of authors, and short forms that can be mistaken for a name.
NOT_A_NAME = {'ex', 'in', 'et', 'and', 'von', 'van', 'der', 'den', 'de', 'del', 'della', 'di', 'da', 'do', 'dos', 'du', 'des', 'la', 'le', 'les', 'el', 'al', 'the', 'nom', 'sensu', 'emend', 'apud',
              'non', 'nec', 'auct', 'fil', 'filius', 'jun', 'junior', 'sen', 'bis', 'ter', 'zu', 'zur', 'af', 'av', 'ch', 'th', 'ph', 'fr', 'st', 'wm', 'jr', 'sr', 'ined', 'unpublished'}
SHORT = {'l': 'linnaeus', 'linn': 'linnaeus', 'linne': 'linnaeus', 'f': 'fabricius', 'fabr': 'fabricius', 'fab': 'fabricius', 'dc': 'candolle', 'lam': 'lamarck', 'fr': 'fries', 'sm': 'smith', 'br': 'brown'}
# Ways to spell the same sound in Latin: Nephrotoma iavana and Nephrotoma javana.
SOUNDS = (('ae', 'e'), ('oe', 'e'), ('ue', 'u'), ('ph', 'f'), ('th', 't'), ('rh', 'r'), ('ch', 'c'), ('ck', 'c'), ('qu', 'c'), ('k', 'c'), ('y', 'i'), ('j', 'i'), ('z', 's'), ('w', 'v'))


UMLAUT = re.compile('([aou])e')


def simple(text):
    """Small letters without accents."""
    return ''.join(c for c in unicodedata.normalize('NFKD', text.lower().translate(LETTERS)) if not unicodedata.combining(c))


def sound(word):
    """The same for two ways to spell one word: brasiliensis and braziliensis, nigro-alare and nigroalare."""
    word = simple(stem(word)).replace('-', '')
    for a, b in SOUNDS:
        word = word.replace(a, b)
    return re.sub(r'(.)\1', r'\1', word)


def nearly(one, other):
    """Two words that differ by about one letter, such as elbrusensis and elbursensis. That alone is no proof: a list must say that the two names are one species."""
    words = difflib.SequenceMatcher(None, stem(one), stem(other))
    return words.real_quick_ratio() >= .87 and words.quick_ratio() >= .87 and words.ratio() >= .87           # the first two only save time


class Nearly:
    """Finds the names of a genus that have nearly the same second word: Bradybaena radicidola for Bradybaena radicicola."""

    def __init__(self, names):
        self.names = collections.defaultdict(list)
        for name in names:
            for key in self.keys(name):
                self.names[key].append(name)

    @staticmethod
    def keys(name):
        """If two words differ by a letter, then the beginning or the end of the word is the same."""
        genus, word = name.split(' ')
        return (genus, stem(word)[:3]), (genus, '-' + stem(word)[-4:])

    def like(self, name):
        return [x for x in dict.fromkeys(x for key in self.keys(name) for x in self.names.get(key, ())) if x != name and nearly(x.split(' ')[1], name.split(' ')[1])]


def people(text):
    """The names in one part of an author text, in small letters. Linnaeus, Fabricius and Fries are often just one or two letters: "L.", "Fr."."""
    text = re.sub(r'\bMc (?=[A-Z])', 'Mc', re.sub(r'\bTh\. ?Fr\.', 'Thfries', text))            # a son of Fries
    text = re.sub(r'(?<=[a-z.])\.? ?\bf(?:il)?\.', '. ', text)                                 # "L.f." and "Hook.f.": the son
    words = re.findall(r'[^\W\d_]+', simple(text))
    return [SHORT.get(w, w) for w in words if len(w) > 1 and w not in NOT_A_NAME] or [SHORT[w] for w in words if w in SHORT]


def first_described(author):
    """(names of those who first described it, the year or '', was it moved to another genus since?)

    "(Linnaeus, 1758)" in brackets means that Linnaeus put the species in another genus. Botanists and zoologists share this rule."""
    author = author.replace('[', '').replace(']', '')
    inside = re.match(r'\s*\(([^)]*)\)', author)
    core = inside[1] if inside else author
    year = re.search(r'\b(1[6-9]\d\d|20\d\d)\b', core) or re.search(r'\b(1[6-9]\d\d|20\d\d)\b', author)
    if re.search(r'\bex\b', core):                      # the one after "ex" published the name
        core = re.split(r'\bex\b', core)[-1]
    core = re.split(r'\bin\b', core)[0] or core         # the one before "in" wrote the description
    return tuple(people(core)), year[0] if year else '', bool(inside)


def one_person(a, b):
    """Lists shorten names and write foreign ones in several ways: Hemsl. and Hemsley, Kiritchenko and Kiritshenko, Böttger and Boettger."""
    if a == b or 'd' + a == b or a == 'd' + b or UMLAUT.sub(r'\1', a) == UMLAUT.sub(r'\1', b):           # d'Orbigny is also written dOrbigny
        return True
    if min(len(a), len(b)) < 3:
        return False
    return a.startswith(b) or b.startswith(a) or a[:5] == b[:5] and min(len(a), len(b)) > 6 or sound(a) == sound(b)


def compare(mine, theirs):
    """Two names with the same second word, in one family or order. Do their authors tell that they are one species? None if an author is missing."""
    (a, year, moved), (b, year2, moved2) = first_described(mine), first_described(theirs)
    if not a or not b:
        return None
    if not any(one_person(x, y) for x in a for y in b):
        return OTHER
    if year and year2 and abs(int(year) - int(year2)) > 3:
        return OTHER                                    # Breuning alone named five beetles "kaszabi"
    team = len(a) == len(b) and all(one_person(x, y) for x, y in zip(a, b))
    if (moved or moved2) and team and year == year2:
        return SAME
    return MAYBE


def one_author(mine, theirs):
    """Two names with the same second word. Did the same people give them? mine, theirs: what lists say about each name. "(Vahl) Endl., 1841" has the year in
    which Endlicher moved the plant to another genus. Vahl had described it in 1790, so only the brackets count."""
    first = lambda a: re.sub(r'^(\([^)]*\))[^\d]*[^\W\d_]{2}.*', r'\1', a)
    return any(compare(first(a), first(b)) not in (None, OTHER) for a in mine for b in theirs)


def same_people(mine, lists):
    """Does a list name the very same people, and the same year? If names of one genus differ by about a letter, then this is one species."""
    a, year, _ = first_described(mine)
    return bool(a and year) and any(year == year2 and len(a) == len(b) and all(map(one_person, a, b)) for b, year2, _ in map(first_described, lists))


def one_species(mine, theirs):
    """Two lists have the same name, each with its author. Is it one species? No, if other people gave it to something else in another year: Meigen in 1838
    to a living crane fly, Scudder in 1894 to a fossil one. None if the authors do not tell."""
    (_, year, moved), (_, year2, moved2) = first_described(mine), first_described(theirs)
    a, b = ([w for part in re.split(r'[()]|\bex\b', x) for w in people(part)] for x in (mine, theirs))
    if not a or not b:
        return None
    apart = bool(year and year2) and abs(int(year) - int(year2)) > 3
    if any(one_person(x, y) for x in a for y in b):
        return None if apart else True
    # Two people in the same year are most likely one author, written in two ways. And some lists give the one who moved a species to another genus later. That
    # one is not in brackets.
    late = moved and not moved2 and year2 > year or moved2 and not moved and year > year2 > ''
    return None if year and year2 and (not apart or late) else False


def others(mine, lists):
    """Do all lists say that it was somebody else who described the other one?"""
    return bool(lists) and all(one_species(mine, theirs) is False for theirs in lists)


def verdict(mine, lists):
    """The same for everything that the lists say about the other name."""
    said = [compare(mine, theirs) for theirs in lists]
    return SAME if SAME in said else MAYBE if MAYBE in said or not any(said) else OTHER


# Endings of the second word that go with the genus: pacificus, pacifica, pacificum. And bradyi is also written bradyii.
GENDERS = ('us', 'a', 'um', 'os', 'on'), ('is', 'e'), ('er', 'ra', 'rum'), ('er', 'ris', 're'), ('ii', 'i')


def same_word(one, other):
    """Are two second words the same, but for a hyphen, an accent or an ending that goes with the genus? Two species of one genus cannot have such names."""
    a, b = (simple(x).replace('-', '') for x in (one, other))
    begins = lambda word, ends: {word[:-len(end)] for end in ends if word.endswith(end) and len(word) > len(end) + 2}
    return a == b or any(begins(a, ends) & begins(b, ends) for ends in GENDERS)


def twice_accepted(species, names, older):
    """The Catalogue of Life accepts some species under two names, because its lists overlap or still have an entry from before the species moved to another
    genus: the fish Pycnochromis pacifica is there as Chromis pacifica too. Two accepted names are one species if both go back to the same first name by the
    same people. The same is true if they only differ in an ending that goes with the genus: Nicholsina usta and Nicholsina ustus, a parrotfish.
    Returns id of an entry that does not count -> id of the one that does.

    species: id -> (name, author, accepted for sure?, id of its first name or ''). names: id -> (name, author), for those first names. older: id -> older
    names of the species, each with its author, for species without a first name."""
    again, described_by = {}, lambda author: first_described(author)[0]

    def best(i):
        """An entry that is accepted for sure, with an author, in another genus than at first, and by the latest author."""
        name, author, sure, _ = species[i]
        moved = author.lstrip()[:1] == '('
        later = re.findall(r'\b(?:1[6-9]|20)\d\d\b', author.rpartition(')')[2]) if moved else []
        return not sure, not author, not moved, -int(later[-1]) if later else 0, name, i

    def join(groups, one):
        for some in groups.values():
            todo = sorted(some, key=best) if len(some) > 1 else []
            while len(todo) > 1:
                stays, *todo = todo
                for i in [i for i in todo if one(i, stays, *(species[x][0].split(' ')[-1] for x in (i, stays)))]:
                    again[i] = stays
                    todo.remove(i)

    groups, by = collections.defaultdict(list), {}
    for i, (name, author, _, first) in species.items():
        said = [names[first]] if first in names else [(name, author)]
        if first not in names and author.lstrip()[:1] == '(':           # in brackets: it had another name at first
            word = stem(name.split(' ')[-1])
            said = list(dict.fromkeys((n, a) for n, a in older.get(i, ()) if n.count(' ') == 1 and stem(n.split(' ')[1]) == word and a.lstrip()[:1] != '(' and compare(author, a) == SAME))
        if len(said) == 1:
            groups[said[0][0]].append(i)
            by[i] = said[0][1]

    def one_first_name(i, stays, word, other):
        a, b = described_by(species[i][1]), described_by(species[stays][1])
        return one_species(by[i], by[stays]) and nearly(word, other) and (not a or not b or any(one_person(x, y) for x in a for y in b))
    join(groups, one_first_name)

    groups = collections.defaultdict(list)
    for i, (name, *_) in species.items():
        if i not in again and name.count(' ') == 1:
            genus, word = name.split(' ')
            groups[genus, stem(simple(word).replace('-', ''))].append(i)

    def only_the_ending(i, stays, word, other):
        a, b = species[i][1], species[stays][1]
        return word != other and same_word(word, other) and (one_species(a, b) or not described_by(a) or not described_by(b))
    join(groups, only_the_ending)
    return again
