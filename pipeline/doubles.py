"""Is a species on the tree already, under another name?

Species are moved to another genus now and then, and lists do not spell every name in the same way. These rules compare a
species with names on the tree that the Catalogue of Life does not know. They look at the second word of the name, which
stays with a species for good apart from its Latin ending, and at the people who first described it.
"""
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
SHORT = {'l': 'linnaeus', 'linn': 'linnaeus', 'linne': 'linnaeus', 'f': 'fabricius', 'fabr': 'fabricius', 'fab': 'fabricius', 'dc': 'candolle', 'lam': 'lamarck'}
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
    return difflib.SequenceMatcher(None, stem(one), stem(other)).ratio() >= .87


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
    words = [w for w in re.findall(r'[^\W\d_]+', simple(core)) if w not in NOT_A_NAME]
    names = [SHORT.get(w, w) for w in words if len(w) > 1]
    if not names:                                       # Linnaeus and Fabricius are often just one letter
        names = [SHORT[w] for w in words if w in SHORT]
    return tuple(names), year[0] if year else '', bool(inside)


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


def one_species(mine, theirs):
    """Two lists have the same name, each with its author. Is it one species? No, if other people gave it to something else in another year: Meigen in 1838
    to a living crane fly, Scudder in 1894 to a fossil one. None if the authors do not tell."""
    (_, year, moved), (_, year2, moved2) = first_described(mine), first_described(theirs)
    a, b = ([w for w in re.findall(r'[^\W\d_]+', simple(x)) if len(w) > 1 and w not in NOT_A_NAME] for x in (mine, theirs))
    if not a or not b:
        return None
    apart = bool(year and year2) and abs(int(year) - int(year2)) > 3
    if any(one_person(SHORT.get(x, x), SHORT.get(y, y)) for x in a for y in b):
        return None if apart else True
    # Two people in the same year are most likely one author, written in two ways. And some lists give the one who moved a species to another genus later.
    late = moved and year2 > year or moved2 and year > year2 > ''
    return None if year and year2 and (not apart or late) else False


def verdict(mine, lists):
    """The same for everything that the lists say about the other name."""
    said = [compare(mine, theirs) for theirs in lists]
    return SAME if SAME in said else MAYBE if MAYBE in said or not any(said) else OTHER
