"""Which organism an entry of Wikidata is about: on small invented lists."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from names import Around, Meant  # noqa: E402

# id: name, rank, has DNA, extinct, id of the group around it
TAX = {1: ('Equus', 'genus', True, False, 0), 2: ('Equus burchellii', 'species', True, False, 1), 3: ('Equus burchellii quagga', 'subspecies', True, False, 2),
       4: ('Archaea', 'domain', True, False, 0), 5: ('Pyxicephalus adspersus', 'species', True, False, 0),
       6: ('Globicephala', 'genus', True, False, 0), 7: ('Globicephala melas', 'species', True, False, 6),
       8: ('Ladona depressa', 'species', True, False, 0), 9: ('Libellula sylvia', 'species', True, False, 0),
       10: ('Citrus aurantium', 'species', True, False, 0), 11: ('Mantella cowani', 'species', True, False, 0), 12: ('Mantidactylus cowanii', 'species', True, False, 0),
       13: ('Holarrhena pubescens', 'species', True, False, 0), 14: ('Iguana iguana', 'species', True, False, 0), 15: ('Gallus gallus', 'species', True, False, 0)}
ALSO = {'Equus burchellii': ['Equus quagga'], 'Libellula sylvia': ['Libellula depressa']}
CALLED = {'zebra': {'Equus quagga'}, 'bullfrog': {'Pyxicephalus adspersus'}, 'archaea': {'Archaea'}, 'pilot whale': {'Globicephala melas'}, 'chaser': {'Libellula depressa'},
          'orange': {'Citrus aurantium'}, 'frog': {'Mantella cowanii'}, 'wrightia': {'Wrightia antidysenterica'}, 'iguana': {'Iguana loca'}, 'chicken': {'Gallus gallus domesticus'}}
ACCEPTED = {'Holarrhena pubescens', 'Wrightia antidysenterica', 'Iguana iguana', 'Gallus gallus'}


def meant(number, entry, **more):
    return Meant(TAX, set(TAX), {20: 10}, ALSO, ACCEPTED, CALLED, **more)(number, entry)


def test_the_number_is_right():
    assert meant(2, 'zebra') == (2, True) and meant(4, 'archaea') == (4, True) and meant(10, 'orange') == (10, True)
    assert meant(20, 'orange') == (10, True)                # the number of an older name that is gone
    assert meant(1, 'an entry without a name') == (0, False)          # a person or a disease


def test_the_number_is_that_of_another_organism():
    assert meant(3, 'zebra') == (2, True)                   # the quagga is only a part of the plains zebra, which is here under an older name
    assert meant(4, 'bullfrog') == (5, True)                # an African bullfrog is not an archaeon
    assert meant(12, 'frog') == (11, True)                  # the same genus, and another Latin ending
    assert meant(0, 'bullfrog') == (5, True) == meant(99, 'bullfrog')       # no number, or one that is not on the tree
    assert meant(99, 'chaser') == (9, True)
    assert meant(13, 'wrightia') == (0, False)              # two accepted species, and the other one is not on the tree


def test_the_number_counts_more_than_a_doubtful_name():
    assert meant(6, 'pilot whale') == (6, False)            # an entry about the genus with the name of a species in it
    assert meant(8, 'chaser') == (8, False)                 # another point has this as an older name, but this one has the same second word
    assert meant(14, 'iguana') == (14, False)               # a wrong name


def test_tame_forms():
    assert meant(15, 'chicken') == (15, True)               # the tame form is not on the tree by itself: it is a part of this species
    tax = {1: ('Sus scrofa', 'species', True, False, 0), 2: ('Sus scrofa domesticus', 'subspecies', True, False, 1), 3: ('Equus ferus', 'species', True, False, 0),
           4: ('Equus caballus', 'species', True, False, 0)}
    decide = Meant(tax, set(tax), {}, {}, set(), {'pig': {'Sus scrofa domesticus'}, 'horse': {'Equus ferus caballus'}}, lower={'Equus ferus caballus': 'Equus caballus'})
    assert decide(1, 'pig') == (2, True) == decide(2, 'pig') and decide(3, 'horse') == (4, True)


def test_the_title_of_the_article_counts_more_than_the_name():
    """Somebody gave the entry of the noble pen shell the name of another one."""
    tax = {1: ('Pinna nobilis', 'species', True, False, 0), 2: ('Pinna rudis', 'species', True, False, 0), 3: ('Gorilla', 'genus', True, False, 0), 4: ('Gorilla gorilla', 'species', True, False, 3)}
    called, titles = {'x': {'Pinna rudis'}, 'y': {'Gorilla gorilla'}, 'z': {'Pinna rudis'}}, {'x': 'Pinna nobilis (mollusc)', 'y': 'Gorilla', 'z': 'Noble pen shell'}
    decide = Meant(tax, set(tax), {}, {}, set(), called, titles)
    assert decide(1, 'x') == (1, True) == decide(99, 'x') and decide(2, 'z') == (2, True)
    assert decide(4, 'y') == (4, True) == decide(99, 'y')   # a title of one word can be an everyday name, or that of a genus


def test_genera_with_one_name():
    # a butterfly and a mite are here. The plant of the same name is a fossil, and so is the one like the mite. Both have a number in Open Tree
    tax = {1: ('Metazoa', 'kingdom', True, False, 0), 2: ('Insecta', 'class', True, False, 1), 3: ('Cooksonia', 'genus', True, False, 2), 4: ('Arachnida', 'class', True, False, 1),
           5: ('Walchia', 'genus', True, False, 4), 6: ('Archaeplastida', 'kingdom', True, False, 0), 7: ('Cooksonia', 'genus', False, True, 6), 8: ('Walchia', 'genus', False, True, 6),
           9: ('Lycaenidae', 'family', True, False, 2), 10: ('Cooksonia', 'genus', False, False, 9), 11: ('Eomys', 'genus', True, False, 1)}
    called = {'plant': {'Cooksonia'}, 'butterfly': {'Cooksonia'}, 'conifer': {'Walchia'}, 'mouse': {'Eomys'}}
    decide = Meant(tax, {1, 2, 3, 4, 5, 6, 11}, {}, {}, set(), called)
    assert decide(7, 'plant') == (0, False) == decide(8, 'conifer') and decide(3, 'butterfly') == (3, True)
    assert decide(10, 'butterfly') == (3, True)                 # Open Tree has the butterfly twice, both times among the insects
    assert decide(0, 'plant') == (0, False) and decide(0, 'mouse') == (11, True)               # without a number only a name that nothing else has will do
    decide = Meant(tax, {1, 2, 3, 4, 5, 6, 11}, {}, {}, set(), called, told={'plant': 0, 'butterfly': 3, 'mouse': 0})
    assert decide(0, 'plant') == (0, False) == decide(0, 'mouse') and decide(7, 'butterfly') == (3, True)          # the number in the Catalogue of Life counts more


def test_two_organisms_of_one_name():
    tax = {1: ('Ficus variegata', 'species', True, False, 0), 2: ('Ficus variegata', 'species', True, False, 0), 3: ('Ficus alba', 'species', True, False, 0)}
    decide = Meant(tax, set(tax), {}, {}, {'Ficus variegata'}, {'x': {'Ficus variegata'}})
    assert decide(2, 'x') == (2, True) and decide(3, 'x') == (3, False) and decide(9, 'x') == (0, False)


# A grass and a fish, a moth and a fly: each pair has one name. Two genera of algae that lists do not agree about, a fish and a lobster.
LIFE = {i: (name, rank, True, False, up) for i, name, rank, up in (
    (1, 'Metazoa', 'kingdom', 0), (2, 'Actinopterygii', 'class', 22), (3, 'Characidae', 'family', 2), (4, 'Cynodon', 'genus', 3), (5, 'Archaeplastida', 'no rank', 0),
    (6, 'Poales', 'order', 5), (7, 'Poaceae', 'family', 6), (8, 'Cynodon', 'genus', 7), (9, 'Insecta', 'class', 23), (10, 'Lepidoptera', 'order', 9), (11, 'Diptera', 'order', 9),
    (12, 'Vidalia', 'genus', 10), (13, 'Vidalia', 'genus', 11), (14, 'Chlorophyceae', 'class', 24), (15, 'Elakatothrix', 'genus', 14), (16, 'Klebsormidiophyceae', 'class', 25),
    (17, 'Percidae', 'family', 2), (18, 'Zingel', 'genus', 3), (19, 'Nephropidae', 'family', 26), (20, 'Homarus', 'genus', 19), (21, 'Homarus gammarus', 'species', 20),
    (22, 'Chordata', 'phylum', 1), (23, 'Arthropoda', 'phylum', 1), (24, 'Chlorophyta', 'phylum', 5), (25, 'Charophyta', 'phylum', 5), (26, 'Crustacea', 'subphylum', 23),
    (27, 'Fungi', 'kingdom', 0), (28, 'Yeasts', 'class', 27), (29, 'Cynodon', 'genus', 28))}
AROUND = {'grass': ('Poaceae', 'Poales', 'Plantae'), 'fish': ('Characidae', 'Actinopterygii', 'Animalia'), 'moth': ('Lepidoptera', 'Insecta', 'Animalia'),
          'alga': ('Klebsormidiophyceae', 'Plantae'), 'zingel': ('Percidae', 'Actinopterygii', 'Animalia'), 'bacterium': ('Bacteria',), 'somewhere': ('Biota',),
          'lobster': ('Characidae', 'Actinopterygii', 'Animalia'), 'part': ('Poaceae',), 'sac fungus': ('Yeasts', 'Fungi')}


def test_groups_around_an_entry():
    around = Around(LIFE, AROUND)
    assert around.another('grass', 4) and not around.another('grass', 8) and around.another('fish', 8) and not around.another('fish', 4)
    assert around.another('moth', 13) and not around.another('moth', 12)            # insects of two orders
    assert around.another('lobster', 20) and around.another('moth', 20)             # a fish, an insect and a crustacean
    assert not around.another('alga', 15)                       # only one genus of algae can have this name, so the lists do not agree about its place
    assert not around.another('zingel', 18)                     # another family of the same class of fishes
    assert around.another('bacterium', 20) and around.another('bacterium', 8)
    assert not around.another('unknown', 8) and not around.another('part', 8)               # nothing to compare, or not up to a kingdom
    assert around.another('somewhere', 4) and not around.another('somewhere', 8) and not around.another('somewhere', 22)         # in no kingdom, but not for a phylum
    assert not Around(LIFE, AROUND, {'bacterium': {'Animalia'}}).another('bacterium', 18)          # the entry about the animals themselves
    assert around.level('grass', 8) == 7 and around.level('zingel', 18) == 15 and around.level('grass', 4) == 99 == around.level('moth', 20)
    two = {**LIFE, 30: ('Elakatothrix', 'genus', True, False, 16)}
    assert Around(two, AROUND).another('alga', 15) and not Around(two, AROUND).another('alga', 30)           # there are two after all


def test_the_groups_around_it_decide_about_a_genus():
    called = {'grass': {'Cynodon'}, 'fish': {'Cynodon'}, 'moth': {'Vidalia'}, 'alga': {'Elakatothrix'}, 'lobster': {'Homarus gammarus'}, 'bacterium': {'Homarus'}}
    decide = lambda **more: Meant(LIFE, set(LIFE), {}, {}, set(), called, around=AROUND, **more)
    assert decide()(4, 'grass') == (8, True) == decide()(8, 'grass') == decide()(0, 'grass')           # the number is the one of the fish
    assert decide(told={'grass': 8})(4, 'grass') == (8, True) and decide()(8, 'fish') == (4, True)
    assert decide()(13, 'moth') == (12, True) and decide()(15, 'alga') == (15, True) == decide()(0, 'alga')
    assert decide()(21, 'lobster') == (21, True)                # somebody has put the species into a wrong group there, but its name is right
    assert decide()(20, 'bacterium') == (0, False)              # a bacterium with the name of the lobster
    assert decide(told={'bacterium': 20})(20, 'bacterium') == (20, True)             # two numbers that agree count more than the groups
    assert decide(told={'moth': 21})(0, 'moth') == (12, True)   # the number of something else, which has another name


def test_only_the_number_leads_to_it():
    called = {'fish': {'Epigonus'}, 'grass': {'Capriola'}, 'part': {'Cynodium'}, 'zingel': {'Homarus vulgaris'}, 'alga': {'Elakatotrix'}}
    decide = Meant(LIFE, set(LIFE), {}, {}, set(), called, {'person': 'Carl Linnaeus', 'unknown': 'Cynodon'}, around=AROUND)
    assert decide(8, 'grass') == (8, False) and decide(8, 'part') == (8, False)           # in the same family
    assert decide(18, 'fish') == (18, False) and decide(8, 'fish') == (0, False) and decide(20, 'fish') == (0, False)         # a lobster is not a fish
    assert decide(21, 'zingel') == (0, False) and decide(20, 'alga') == (0, False) and decide(15, 'alga') == (0, False)
    assert decide(8, 'person') == (0, False) and decide(8, 'unknown') == (8, False)


def test_one_organism_for_each_entry():
    called = {'grass': {'Cynodon'}, 'fish': {'Zingel'}, 'lobster': {'Homarus'}}
    decide = Meant(LIFE, set(LIFE), {}, {'Zingel': ['Cynodon zingel']}, set(), called, around=AROUND)
    assert decide.best('grass', {4: True, 8: True}) == [8] == decide.best('grass', {8: True, 4: True})
    assert decide.best('fish', {4: False, 18: True}) == [18]
    assert decide.best('lobster', {20: True, 21: False}) == [20, 21]         # the genus and its only species have one article
