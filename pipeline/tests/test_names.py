"""Which organism an entry of Wikidata is about: on small invented lists."""
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import names  # noqa: E402
from names import (Around, Meant, bearers, fossil_entries, is_about, is_chinese, is_form, is_genus_alone, is_latin, is_other_name, of_one_only, owners, tidy,  # noqa: E402
                   without_lists)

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


def test_a_form_is_no_everyday_name():
    known = {'Mentha longifolia', 'Cryptococcus neoformans', 'Solanum tuberosum', 'Aloe vera'}
    for name in ('Mentha longifolia var. asiatica', 'Cryptococcus neoformans serotype A', 'Solanum tuberosum Group Phureja', 'Marmoratus species group', 'Intrudens complex'):
        assert is_form(name, known), name
    for name in ('Wild mint', 'Aloe vera', 'Red panda', 'Grouper', 'Northern long-eared owl'):
        assert not is_form(name, known), name


def test_the_genus_alone_is_no_everyday_name_of_a_species():
    species = {'Ouret': 1, 'Psychotria': 2000, 'Phainopepla': 1, 'Boa': 4}
    assert is_genus_alone('psychotria', 'Psychotria garberiana', 'wikidata', 1, species) and is_genus_alone('Boa', 'Boa constrictor', 'grin', 1, species)
    assert not is_genus_alone('Phainopepla', 'Phainopepla nitens', 'catalogue of life', 1, species)     # the only species
    assert not is_genus_alone('Boa', 'Boa constrictor', 'ncbi', 1, species) and not is_genus_alone('Boa', 'Boa constrictor', 'grin', 2, species)
    assert not is_genus_alone('Wild coffee', 'Psychotria nervosa', 'grin', 1, species) and not is_genus_alone('Boa', 'Boa', 'grin', 1, species)
    was = ['Aerva lanata', 'Ouret lanata var. leucuroides']         # the former genus says as little. But gardeners do say coleus
    assert is_genus_alone('Aerva', 'Ouret lanata', 'grin', 1, species, was) and not is_genus_alone('Aerva', 'Ouret lanata', 'grin', 2, species, was)
    assert not is_genus_alone('Ouret', 'Ouret lanata', 'grin', 1, species, was) and not is_genus_alone('Mountain knotgrass', 'Ouret lanata', 'grin', 1, species, was)


def test_a_title_can_be_a_scientific_name():
    words = collections.Counter({'common': 900, 'eagle': 90, 'koala': 3, 'bee': 500, 'eater': 60, 'cordata': 1})
    latin = lambda title, name, entry=(), known=(), rank='species': is_latin(title, name, rank, entry, set(known), words)
    assert latin('Saxatilia frenata', 'Crenicichla frenata')                            # a new genus that no list has yet
    assert latin('Clavulina cristata', 'Clavulina coralloides', known=['Clavulina cristata'])
    assert latin('Eleutherodactylus koala', 'Pristimantis koala', known=['Eleutherodactylus koala'])
    assert latin('Regiscolia maculata', 'Megascolia maculata', ['Regiscolia maculata'])
    assert latin('Acharagma aguirreanum', 'Acharagma aguirreana', ['Acharagma aguirreana'])
    assert latin('Tinthia', 'Microsphecia', known=['Tinthia'], rank='genus') and latin('Stadtmannia', 'Stadmannia', rank='genus') and latin('× Fatshedera', 'Fatshedera lizei')
    assert not latin('Common eagle', 'Aquila communis') and not latin('Blue-cheeked bee-eater', 'Merops persicus')
    assert not latin('Koala', 'Phascolarctos cinereus', known=['Koala'])                # an English word, although a genus has this name too
    assert not latin('Goldcrest', 'Regulus regulus') and not latin('Nummulite', 'Nummulites', rank='genus') and not latin('Kauaʻi ʻelepaio', 'Chasiempis sclateri')
    assert not latin('Cetacean', 'Cetacea', rank='infraorder')


def test_another_name_and_another_spelling():
    assert is_other_name('Saxatilia frenata', 'Crenicichla frenata') and is_other_name('Orixalus carinensis', 'Kurixalus carinensis')
    assert is_other_name('Oliva esiodina', 'Oliva jaspidea') and not is_other_name('Tinthia', 'Microsphecia')
    assert not is_other_name('Panthera gombaszogensis', 'Panthera gombaszoegensis') and not is_other_name('Artrolepis filicauda', 'Arotrolepis filicauda')


def test_an_older_name_of_two_organisms():
    """Two snails have "Zonitoides nitidus" as another name, and the everyday names of it are for the one with the same word."""
    also = {'Zonitoides nitida': ['Zonitoides nitidus'], 'Helix nitens': ['Zonitoides nitidus', 'Zonitoides nitida'], 'Helix gone': ['Helix older']}
    here = {'Zonitoides nitida', 'Helix nitens'}
    assert owners(also, here) == owners(dict(reversed(also.items())), here) == {'Zonitoides nitidus': 'Zonitoides nitida'}
    assert owners({'Salix alba': ['Salix regalis'], 'Populus regalis': ['Salix regalis']}, {'Salix alba', 'Populus regalis'}) == {'Salix regalis': 'Populus regalis'}
    plants = {'Lithospermum bejariense': ['Lithospermum caroliniense'], 'Lithospermum carolinense': ['Lithospermum caroliniense']}
    assert owners(plants, set(plants)) == {'Lithospermum caroliniense': 'Lithospermum carolinense'}


def test_a_code_is_no_name():
    assert tidy('s__Lactococcus_A piscium') == '' and tidy('Blue_whale (animal)') == 'Blue whale'


def test_stray_marks_in_names():
    assert tidy("(Walker's cattleya") == "Walker's cattleya" and tidy('“Kanchanaburi spotted bent-toed gecko”') == 'Kanchanaburi spotted bent-toed gecko'
    assert tidy('Buttercup genus') == 'Buttercup' and tidy('Genus of the year') == 'Genus of the year'
    assert tidy('Blakiston`s eagle owl') == tidy('Blakiston´s eagle owl') == tidy('Blakiston’s eagle owl') == "Blakiston's eagle owl"
    assert tidy('`ama`u') == 'ʻamaʻu'                       # a letter of Hawaiian
    assert tidy('Lion (animal)') == 'Lion'
    assert tidy('Coomon stinkhorn') == 'Common stinkhorn' and tidy('Common stinkhorn') == 'Common stinkhorn'                  # see curated/misspelled_names.csv


def test_chinese_names_in_our_letters():
    assert all(map(is_chinese, ('Duo hua su xin', 'Yin shan', 'Yun nan shan he tao', 'Hai er shen', 'Er ye shu')))
    assert not any(map(is_chinese, ('Man to man', 'Ginger', 'Shan', 'Red panda', 'Bar jack', 'Pineapple', 'Lion fish', 'Ling')))


def test_several_names_in_one():
    assert without_lists(['European hamster', 'Common hamster', 'Common hamster, european hamster, black-bellied hamster']) == ['European hamster', 'Common hamster']
    assert without_lists(['Giant earwig, tawny earwig']) == ['Giant earwig'] and without_lists([]) == []


def test_a_genus_with_the_name_of_one_species():
    tax = {1: ('Felidae', 'family', True, False, 0), 2: ('Lynx', 'genus', True, False, 1), 3: ('Lynx rufus', 'species', True, False, 2), 4: ('Lynx canadensis', 'species', True, False, 2),
           5: ('Lynx lynx', 'species', True, False, 2), 6: ('Cavia', 'genus', True, False, 0), 7: ('Cavia porcellus', 'species', True, False, 6), 8: ('Cavia aperea', 'species', True, False, 6),
           9: ('Vulpes', 'genus', True, False, 0), 10: ('Vulpes vulpes', 'species', True, False, 9), 11: ('Vulpes lagopus', 'species', True, False, 9), 12: ('Lynx rufus texensis', 'subspecies', True, False, 3),
           13: ('Lutra', 'genus', True, False, 0), 14: ('Lutra lutra', 'species', True, False, 13)}
    common = {1: ['Bobcats'], 2: ['Bobcats', 'Lynxes'], 3: ['Bobcat'], 4: ['Canada lynx'], 5: ['Eurasian lynx'], 6: ['Guinea pigs'], 7: ['Guinea pig'], 8: ['Brazilian guinea pig'],
              9: ['Gray foxes', 'Silver foxes'], 10: ['Red fox', 'Silver fox'], 11: ['Arctic fox', 'Grey fox'], 13: ['Eurasian otters'], 14: ['Eurasian otter']}
    titled = {3: 'Bobcat', 7: 'Guinea pig', 10: 'Red fox', 11: 'Grey fox', 14: 'Eurasian otter'}
    assert of_one_only(common, titled, tax) == {2: {'Bobcats'}, 9: {'Gray foxes'}}          # not the family, and not a genus with a single species. "Silver fox" is no title
    assert of_one_only(common, {12: 'Bobcat'}, tax) == {2: {'Bobcats'}}                     # the article can be the one of a subspecies, as for the dog


def test_an_animal_and_a_fungus_with_one_name():
    code = {1: 'zoological', 2: 'botanical', 3: '', 4: 'bacterial'}.get
    assert bearers([1, 2], 'zoological', code) == [1] and bearers([1, 2], 'botanical', code) == [2] and bearers([2], 'zoological', code) == []
    assert bearers([3, 1], 'zoological', code) == [1] and bearers([3, 2], 'zoological', code) == [3]          # a ciliate can have a name of either kind
    assert bearers([1, 2, 3], '', code) == [1, 2, 3] and bearers([4], 'bacterial', code) == [4]


def test_the_entry_of_a_fossil():
    """A number can stand at the wrong entry. Then the names have nothing in common."""
    for names, ours in (({'Urile perspicillatus'}, {'Phalacrocorax perspicillatus'}), ({'Lystromycter'}, {'Listromycter'}), ({'Procariama simplex', 'Procariama'}, {'Procariama'}),
                        ({'Xenotosaurus', 'Xenotosuchus'}, {'Xenotosuchus'}), ({'Mosasaurus hoffmanni'}, {'Mosasaurus hoffmannii'}), ({'Neusticemys Fernand & de la Fuen, 1993'}, {'Neusticemys'})):
        assert is_about(names, ours), names
    for names, ours in (({'Koreanosauropus', 'Koreanosauripus'}, {'Sauropoda'}), ({'Hyperodapedontinae'}, {'Poirieria gabbi'}), ({'Kielania'}, {'Harpetidae', 'Harpedidae'}),
                        ({'Dendrorhynchoides curvidentatus'}, {'Ulocrinus fistulosus'}), ({'Tyrannosaurus bataar'}, {'Tyrannosaurus rex'}), (set(), {'Sauropoda'})):
        assert not is_about(names, ours), names


def test_the_article_of_another_organism_with_the_name_of_a_fossil():
    """Brachyodus is a relative of the hippos, and a moss."""
    groups = {1: ('Life', 'unranked clade', '', '', 0), 2: ('Eukaryota', 'unranked clade', '', '', 1), 3: ('Metazoa', 'kingdom', '', '', 2), 4: ('Chordata', 'phylum', '', '', 3),
              5: ('Mammalia', 'class', '', '', 4), 6: ('Anthracotheriidae', 'family', '', '', 5), 7: ('Brachyodus', 'genus', '', '', 6), 8: ('Arthropoda', 'phylum', '', '', 3),
              9: ('Insecta', 'class', '', '', 8), 10: ('Hymenoptera', 'order', '', '', 9), 11: ('Allogaster', 'genus', '', '', 10), 12: ('Coleoptera', 'order', '', '', 9),
              13: ('Lophotrochozoa', 'unranked clade', '', '', 3), 14: ('Phlogites', 'genus', '', '', 13), 15: ('Collenia', 'genus', '', '', 2), 16: ('Brachyodus', 'genus', '', '', 0)}
    around = Around(groups, {'moss': ('Seligeriaceae', 'Bryopsida', 'Plantae', 'Eukaryota'), 'mammal': ('Hippopotamidae', 'Mammalia', 'Chordata', 'Animalia', 'Eukaryota'),
                             'beetle': ('Coleoptera', 'Insecta', 'Arthropoda', 'Animalia'), 'wasp': ('Hymenoptera', 'Insecta', 'Arthropoda', 'Animalia'),
                             'early animal': ('Cambroernida', 'Chordata', 'Animalia'), 'bacterium': ('Cyanobacteria', 'Bacteria')})
    assert around.another_fossil('moss', 7) and not around.another_fossil('mammal', 7)
    assert around.another_fossil('beetle', 11) and not around.another_fossil('wasp', 11)            # insects of two orders
    assert around.another_fossil('wasp', 7)                             # two animals of different phyla
    assert not around.another_fossil('early animal', 14)                # the database does not say what phylum it belongs to
    assert not around.another_fossil('bacterium', 15)                   # a living reef of bacteria, which the database knows as something alive only
    assert not around.another_fossil('moss', 16) and not around.another_fossil('unknown', 7)        # nothing to compare


def test_a_name_that_only_leads_to_a_larger_group_is_no_other_name_of_it(monkeypatch):
    """The article about a Korean footprint stood at the long-necked dinosaurs, because nobody knows more about it than that."""
    table = [('38653', 'Sauropoda', '38653', 'Sauropoda', ''), ('95571', 'Sauropoda', '38653', 'Sauropoda', ''), ('192887', 'Koreanosauripus', '38653', 'Sauropoda', 'nomen nudum'),
             ('1', 'Opisthocoelia', '38653', 'Sauropoda', 'subjective synonym of'), ('2', 'Archaeopterygidae', '53211', 'Avialae', 'invalid subgroup of')]
    monkeypatch.setattr(names, 'rows', lambda *path: [dict(zip(('taxon_no', 'taxon_name', 'accepted_no', 'accepted_name', 'difference'), r)) for r in table])
    counts, called = fossil_entries()
    assert counts == {38653: 38653, 95571: 38653}
    assert called == {38653: {'Sauropoda', 'Opisthocoelia'}}
