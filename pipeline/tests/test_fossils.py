"""Which entries of the Paleobiology Database are one species, and which group a fossil species belongs to. On small invented lists."""
import os
import sys

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from extinct import in_use  # noqa: E402
from fossils import listed_twice, same_name, same_species  # noqa: E402
from graft import home  # noqa: E402
from match import Groups  # noqa: E402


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
