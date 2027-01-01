"""Which entries of the Paleobiology Database are one species, and which group a fossil species belongs to. On small invented lists."""
import os
import sys

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from extinct import in_use  # noqa: E402
from fossils import listed_twice, read_groups, same_name, same_species, traces  # noqa: E402
from graft import genera_twice, home, known_genera, spots, wrong_older_names  # noqa: E402
from match import Groups, Tree, filled  # noqa: E402


def table(*rows, older=()):
    """Rows of the database: (number, accepted number, accepted name, rank, number of the group around it, author, finds, oldest find, youngest find).
    older: earlier names, (number, name, number of the entry it belongs to). The first one of an entry is its first name."""
    t = pd.DataFrame([r if len(r) > 7 else (*r, 5., 2.) for r in rows],
                     columns=['taxon_no', 'accepted_no', 'accepted_name', 'accepted_rank', 'parent_no', 'taxon_attr', 'n_occs', 'firstapp_max_ma', 'lastapp_min_ma'])
    t['taxon_name'], t['orig_no'], t['class'], t['type_taxon'] = t.accepted_name, t.taxon_no, 'Gastropoda', None
    for no, name, entry in older:
        row = t[t.taxon_no == entry].iloc[0].copy()
        if row.orig_no == entry:
            t.loc[t.taxon_no == entry, 'orig_no'] = no
        row['taxon_no'], row['taxon_name'], row['orig_no'] = no, name, t.orig_no[t.taxon_no == entry].iloc[0]
        t.loc[len(t)] = row
    return t


GENERA = [(1, 1, 'Kimberella', 'genus', 0, 'Wade 1972', 9), (2, 1, 'Kimberella', 'genus', 0, 'Glaessner and Wade 1966', 0), (3, 3, 'Turbonilla', 'genus', 0, 'Risso 1826', 9),
          (4, 4, 'Turbonilla (Pyrgolidium)', 'subgenus', 3, 'Monterosato 1884', 9), (5, 5, 'Aus', 'genus', 0, 'Smith 1900', 9)]


def groups_of(*rows, older=()):
    return same_species(table(*GENERA, *rows, older=older))


def test_an_older_name_of_the_genus_is_the_same_species():
    # The database knows that Kimberia (2) is now Kimberella (1), but has the species under both. The current name comes first, although it has fewer finds.
    assert groups_of((10, 10, 'Kimberia quadrata', 'species', 2, '(Glaessner and Wade 1966)', 7), (11, 11, 'Kimberella quadrata', 'species', 1, '(Glaessner and Wade 1966)', 3)) == [[11, 10]]


def test_two_endings_or_a_subgenus_are_the_same_species():
    assert groups_of((10, 10, 'Aus superciliosus', 'species', 5, '(Cope 1880)', 2), (11, 11, 'Aus superciliosum', 'species', 5, 'Cope 1880', 30)) == [[11, 10]]
    assert groups_of((10, 10, 'Turbonilla internodula', 'species', 3, '(Wood 1848)', 5), (11, 11, 'Turbonilla (Pyrgolidium) internodula', 'species', 4, '(Wood 1848)', 8)) == [[11, 10]]


def test_the_same_word_alone_is_not_enough():
    one = 10, 10, 'Aus magnus', 'species', 5, 'Cope 1880', 2
    assert groups_of(one, (11, 11, 'Aus magnus', 'species', 5, 'Marsh 1880', 2)) == []             # another author
    assert groups_of(one, (11, 11, 'Aus magnus', 'species', 5, 'Cope 1881', 2)) == []              # another year
    assert groups_of(one, (11, 11, 'Aus magnus', 'species', 5, None, 2)) == []                     # nobody knows
    assert groups_of(one, (11, 11, 'Turbonilla magnus', 'species', 3, 'Cope 1880', 2)) == []       # another genus
    assert groups_of(one, (11, 11, 'Aus magnificus', 'species', 5, 'Cope 1880', 2)) == []          # another word
    assert groups_of(one, (11, 10, 'Aus magnus', 'species', 5, 'Cope 1880', 2)) == []              # a former name that the database knows


def test_entries_far_apart_in_time_can_be_two_species():
    fly = 10, 10, 'Aus (Aus) inflata', 'species', 5, '(Meunier 1910)', 2, 37.7, 33.9
    assert groups_of(fly, (11, 11, 'Aus (Bus) inflata', 'species', 5, '(Meunier 1910)', 1, .0117, 0.)) == []
    assert groups_of(fly, (11, 11, 'Aus (Bus) inflata', 'species', 5, '(Meunier 1910)', 1, 20.4, 16.)) == [[10, 11]]
    assert groups_of(fly, (11, 11, 'Aus (Bus) inflata', 'species', 5, '(Meunier 1910)', 1, None, None)) == [[10, 11]]         # without a dated find


def test_two_species_that_one_author_gave_the_same_word():
    # Both are in one genus today, but Weaver described a Pleurotoma washingtoniana and a Fasciolaria washingtoniana.
    one, two = (10, 10, 'Kimberella washingtoniana', 'species', 1, '(Weaver 1912)', 7), (11, 11, 'Kimberia washingtoniana', 'species', 2, '(Weaver 1912)', 9)
    assert groups_of(one, two, older=[(20, 'Pleurotoma washingtoniana', 10), (21, 'Fasciolaria washingtoniana', 11)]) == []
    assert groups_of(one, two, older=[(20, 'Pleurotoma washingtoniana', 10), (21, 'Pleurotoma washingtoniana', 11)]) == [[10, 11]]
    assert groups_of(one, two) == [[10, 11]]                                    # nothing says otherwise
    # Nobody knows where the two started, and the author used the word for another snail as well.
    other = 12, 12, 'Aus washingtoniana', 'species', 5, '(Weaver 1912)', 3
    assert groups_of(one, two, other) == []
    assert groups_of(one, two, other, older=[(20, 'Kimberia washingtoniana', 10)]) == [[10, 11]]


def names_of(*rows, older=(), **more):
    t = table(*GENERA, *rows, older=older)
    for column, values in more.items():                 # type_taxon={5: 'Aus magnus'}
        for no, value in values.items():
            t.loc[t.taxon_no == no, column] = value
    return same_name(t)


def test_one_name_in_two_genera_is_one_species():
    was, now = (10, 10, 'Aus magnus', 'species', 5, 'Cope 1880', 30), (11, 11, 'Turbonilla magna', 'species', 3, '(Cope 1880)', 2)
    assert names_of(was, now) == []                                             # two genera, and nothing that connects them
    assert names_of(was, now, older=[(20, 'Aus magnus', 11)]) == [[11, 10]]     # the one that was moved comes first, although it has fewer finds
    both = [(20, 'Ammonites magnus', 10), (21, 'Ammonites magnus', 11)]         # the same first name, in a genus where neither is today
    assert names_of(was, now, older=both) == [[11, 10]]
    assert names_of(was, (11, 11, 'Turbonilla magna', 'species', 3, '(Marsh 1880)', 2), older=[(20, 'Aus magnus', 11)]) == []       # another author


def test_the_entry_to_use():
    was, now = (10, 10, 'Aus magnus', 'species', 5, '(Cope 1880)', 30), (11, 11, 'Turbonilla magna', 'species', 3, '(Cope 1880)', 2)
    both = [(20, 'Ammonites magnus', 10), (21, 'Ammonites magnus', 11)]
    assert names_of(was, now, older=both) == [[10, 11]]                         # both were moved: the one with more finds
    assert names_of(was, now, older=both, type_taxon={3: 'Turbonilla magna', 5: 'Aus primus'}) == [[11, 10]]        # its genus was named for it
    # An entry without a genus comes last.
    lost = 12, 12, 'Aus magnus', 'species', None, '(Cope 1880)', 99
    assert names_of((10, 10, 'Aus magnus', 'species', 5, 'Cope 1880', 1), lost) == [[10, 12]]


def test_one_name_is_not_enough():
    one, two = (10, 10, 'Aus magnus', 'species', 5, '(Conrad 1848)', 9), (11, 11, 'Turbonilla magna', 'species', 3, '(Conrad 1848)', 9)
    # Conrad described a Byssoarca and an Arca with one word.
    assert names_of(one, two, older=[(20, 'Arca (Byssoarca) magna', 10), (21, 'Arca magna', 11)]) == []
    assert names_of(one, two, older=[(20, 'Arca magna', 10), (21, 'Arca magna', 11)]) == [[10, 11]]
    # Schuchert described an Orthoceras olorus baffinense and a Cycloceras baffinensis. A subspecies of the same genus is the same.
    assert names_of(one, two, older=[(20, 'Arca prima magna', 10), (21, 'Aus magnus', 11)]) == []
    assert names_of(one, two, older=[(20, 'Arca prima magna', 10), (21, 'Arca magna', 11), (22, 'Aus magnus', 11)]) == [[10, 11]]
    # Another class, or far apart in time
    shared = [(20, 'Aus magnus', 11)]
    assert names_of(one, two, older=shared) == [[10, 11]]
    assert names_of(one, two, older=shared, **{'class': {11: 'Bivalvia'}}) == []
    assert names_of(one, two, older=shared, **{'class': {11: 'NO_CLASS_SPECIFIED'}}) == [[10, 11]]
    assert names_of((*one, 300., 280.), (*two, 20., 10.), older=shared) == []


def test_pairs_known_to_be_two_species(monkeypatch):
    one, two = (10, 10, 'Aus magnus', 'species', 5, '(Perner 1903)', 9), (11, 11, 'Aus magnum', 'species', 5, '(Perner 1903)', 3)
    assert groups_of(one, two) == names_of(one, two) == [[10, 11]]
    monkeypatch.setattr('fossils.APART', [{11, 10}])
    assert groups_of(one, two) == names_of(one, two) == []


def test_lists_that_share_an_entry_become_one(monkeypatch):
    # By hand 12 is 10, and the rule for two genera finds that 11 is 10. The first one by hand stays first.
    rows = [(10, 10, 'Aus magnus', 'species', 5, 'Cope 1880', 30), (11, 11, 'Turbonilla magna', 'species', 3, '(Cope 1880)', 2), (12, 12, 'Kimberella alta', 'species', 1, '(Hall 1880)', 1)]
    monkeypatch.setattr('fossils.curated', lambda file: [dict(species='Aus magnus', belongs_in='= Kimberella alta #12')])
    assert listed_twice(table(*GENERA, *rows, older=[(20, 'Aus magnus', 11)])) == [[12, 10, 11]]


def test_entries_joined_by_hand(monkeypatch):
    rows = [(10, 10, 'Aus benedenii', 'species', 5, '(Le Hon 1871)', 12), (11, 11, 'Turbonilla benedeni', 'species', 3, '(Hasse 1882)', 31)]
    hand = [dict(species='Turbonilla benedeni', belongs_in='= Aus benedenii #10'), dict(species='Another one', belongs_in='Mollusca #4')]
    monkeypatch.setattr('fossils.curated', lambda file: hand)
    assert listed_twice(table(*GENERA, *rows)) == [[10, 11]]
    hand[0]['belongs_in'] = '= Aus benedenii #5'                                # a wrong number
    with pytest.raises(SystemExit):
        listed_twice(table(*GENERA, *rows))


def test_finds_go_to_the_entry_that_is_shown(monkeypatch):
    monkeypatch.setattr('extinct.one_species', lambda: [[11, 10], [20, 21]])
    finds = pd.Series([10, 11, 10, 20, 21, 30])
    assert list(in_use(finds, {11: 0, 20: 1, 21: 2, 30: 3})) == [11, 11, 11, 20, 21, 30]            # 20 and 21 are both on the tree


def groups_read(*rows, first):
    """Rows as in table(). first: number of an entry -> number of its first name, where it is another one."""
    t = table(*rows).assign(flags=None, is_extant='extinct')
    t['orig_no'] = [first.get(n, n) for n in t.taxon_no]
    accepted, groups = read_groups(t)
    return accepted, {n: (name, rank, around) for n, (name, rank, around, _, _) in groups.items()}


def test_a_number_that_stands_for_two_groups():
    # 4 is the number of the first name of the Cetoniinae (now under 6), and of a later spelling of the tribe Schizorhinini (3) inside them.
    rows = [(1, 1, 'Scarabaeidae', 'family', 0, None, 9), (3, 3, 'Schizorhinini', 'tribe', 4, None, 5), (4, 3, 'Schizorhinini', 'tribe', 4, None, 5), (6, 4, 'Cetoniinae', 'subfamily', 1, None, 9),
            (7, 7, 'Cetonia', 'genus', 4, None, 2), (8, 8, 'Genonota', 'genus', 3, None, 2)]
    accepted, groups = groups_read(*rows, first={4: 3, 6: 4})
    assert groups == {1: ('Scarabaeidae', 'family', 0), 3: ('Schizorhinini', 'tribe', 4), 4: ('Cetoniinae', 'subfamily', 1), 7: ('Cetonia', 'genus', 4), 8: ('Genonota', 'genus', 3)}
    assert accepted[4] == accepted[6] == 4
    # The line with the number of the group can be about another name that was joined with it. The group around it stands in the line with its first name.
    rows = [(1, 1, 'Isoptera', 'infraorder', 0, None, 9), (2, 2, 'Mastotermitidae', 'family', 2, None, 0), (3, 2, 'Mastotermitidae', 'family', 1, None, 57)]
    assert groups_read(*rows, first={2: 9, 3: 2})[1] == {1: ('Isoptera', 'infraorder', 0), 2: ('Mastotermitidae', 'family', 1)}
    with pytest.raises(SystemExit):
        groups_read((1, 1, 'Isoptera', 'infraorder', 1, None, 9), first={})


def test_footprints_and_burrows_have_a_mark():
    groups = {1: ('Sauropus', 'genus', 0, 'extinct', 'IF'), 2: ('Procerithium', 'genus', 0, 'extinct', 'I'), 3: ('Grallatoridae', 'family', 0, 'extinct', ''), 4: ('Pecopteris', 'genus', 0, 'extinct', 'F')}
    assert traces(groups) == {1, 3}         # Procerithium is a sea snail


#   number: (name, rank, number of the group around it)
WORLD = {1: ('Life', 'unranked clade', 0), 2: ('Plantae', 'kingdom', 1), 3: ('Angiospermae', 'phylum', 2), 4: ('Mollusca', 'phylum', 1), 5: ('Gastropoda', 'class', 4), 6: ('Nicolia', 'genus', 5),
         7: ('Nicolidae', 'family', 5), 8: ('Bus', 'genus', 7)}


@pytest.fixture
def world(monkeypatch):
    monkeypatch.setattr('match.curated', lambda file: [])
    groups = Groups({t: (*x, 'extinct', '') for t, x in WORLD.items()})
    return groups, {x[0]: t for t, x in WORLD.items() if x[1] == 'genus'}


def test_a_species_goes_to_its_genus_only_inside_its_group(world):
    assert home(('Nicolia moresneti', 3), *world) == 3          # a fossil tree, and not the snail with the same genus name
    assert home(('Nicolia rugosa', 5), *world) == 6             # listed under the snails only
    assert home(('Nicolia rugosa', 99), *world) == 6            # the database does not know the group
    assert home(('Bus magnus', 7), *world) == 7                 # the family is close enough, it can be meant
    assert home(('Nicolia', 5), *world) == 5                    # not a species


def test_a_number_has_to_fit_the_name_beside_it(world):
    groups, _ = world
    assert groups.one('Nicolia #6') == groups.one('Nicolia') == 6
    with pytest.raises(SystemExit):
        groups.one('Nicolia #5')
    with pytest.raises(SystemExit):
        groups.one('Nicolia #99')


def test_a_genus_that_is_listed_twice_counts_once(monkeypatch):
    groups = {1: ('Bivalvia', 'class', 0), 2: ('Hiatellidae', 'family', 1), 3: ('Glycymeris', 'genus', 2), 4: ('Glycymeris', 'genus', 1), 5: ('Nicolia', 'genus', 1), 6: ('Nicolia', 'genus', 0), 7: ('Nicolia', 'genus', 2)}
    groups = {t: (*x, 'extinct', '') for t, x in groups.items()}
    monkeypatch.setattr('match.curated', lambda file: [dict(group='Glycymeris', was_in='Hiatellidae', belongs_in='= Glycymeris #4')])
    assert known_genera(Groups(groups)) == {'Glycymeris': 4, 'Nicolia': 0}


def test_a_genus_without_species_that_is_not_needed(monkeypatch):
    groups = {1: ('Animalia', 'kingdom', 0), 2: ('Titanopteryx', 'genus', 1), 3: ('Arambourgiania', 'genus', 1), 4: ('Koremagraptus', 'genus', 1), 5: ('Koremagraptus', 'genus', 1), 6: ('Casierius', 'genus', 1),
              7: ('Glossodus', 'genus', 1), 8: ('Hipparionix', 'genus', 1), 9: ('Hipparionix', 'genus', 1), 10: ('Hipparionix (Hipparionix)', 'subgenus', 9), 11: ('Elkinsia', 'genus', 1)}
    monkeypatch.setattr('match.curated', lambda file: [dict(group='Titanopteryx', was_in='Animalia', belongs_in='= Arambourgiania'), dict(group='Koremagraptus #5', was_in='Animalia', belongs_in='= Koremagraptus #4'),
                                                       dict(group='Hipparionix #9', was_in='Animalia', belongs_in='= Hipparionix #8')])
    groups = Groups({t: (*x, 'extinct', '') for t, x in groups.items()})
    fossils = dict(species={20: ('Arambourgiania philadelphiae', 3), 21: ('Glossodus heckelii', 7), 22: ('Hipparionyx major', 10)}, genera={t: (groups.name(t), 1) for t in (2, 4, 5, 6, 8, 11)})
    moved = {'Glossodus heckelii': 'Casierius #6'}
    assert genera_twice(fossils, groups, set(), moved) == {2, 5, 6, 8}              # 4 and 11 stand for their genus
    assert genera_twice(fossils, groups, {20, 21, 22}, moved) == {5}                # the species are not on the tree


def test_a_group_that_is_known_by_the_name_of_a_part_of_it(monkeypatch):
    # Open Tree's list has Pinnipedia as an older name of the true seals. But the fossil database has the sea lions in it too.
    groups = {1: ('Carnivora', 'order', 0), 2: ('Pinnipedia', 'suborder', 1), 3: ('Canidae', 'family', 1), 4: ('Phocidae', 'family', 2), 5: ('Otariidae', 'family', 2),
              6: ('Phoca', 'genus', 4), 7: ('Monachus', 'genus', 4), 8: ('Mirounga', 'genus', 4)}
    tax = {t: x[:2] for t, x in groups.items() if t != 2}
    label = [f'ott{t}' if t in tax else '' for t in range(9)]
    monkeypatch.setattr('match.curated', lambda file: [])
    groups = Groups({t: (*x, 'extinct', '') for t, x in groups.items()})
    found = {t: (4 if t == 2 else t, 0, 4 if t == 2 else t) for t in groups.g}
    assert wrong_older_names(found, groups, tax) == {2}
    place = lambda *parent: spots(Tree(list(parent)), groups, {'living': {}}, found, list(range(1, 9)), label, tax)[0][2]
    assert place(-1, 0, 1, 1, 2, 2, 4, 4, 4) == 2       # seals and sea lions have a branch of their own, point 2, which has no name
    assert place(-1, 0, 1, 2, 2, 2, 4, 4, 4) == 4       # the dogs are in this branch too: the group stays where its name is


def test_names_with_nothing_inside_tell_no_place():
    """Open Tree has Ginkgoopsida as an empty name beside the ginkgo. A group counts only if a genus or a species is in it."""
    label = ['', 'ott1', 'ott2', 'ott3', 'ott4', 'ott5', 'mrcaott4ott6', 'ott6']
    parent = [-1, 0, 1, 0, 3, 4, 3, 6]
    tax = {1: ('Ginkgophyta', 'no rank'), 2: ('Ginkgoopsida', 'class'), 3: ('Ginkgoales', 'order'), 4: ('Ginkgo', 'genus'), 5: ('Ginkgo biloba', 'species'),
           6: ('Ginkgoites', 'genus')}
    assert filled(parent, label, tax) == [True, False, False, True, True, True, True, True]
