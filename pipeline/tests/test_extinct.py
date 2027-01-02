"""Extinct species that the tree has from another list find their entry in the Paleobiology Database, on a small invented tree."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import extinct  # noqa: E402
import facts  # noqa: E402

DATABASE = """taxon_no,accepted_no,accepted_name,accepted_rank,phylum,class
1,1,Mammuthus primigenius,species,Chordata,Mammalia
2,1,Mammuthus primigenius,species,Chordata,Mammalia
3,3,Fulica newtonii,species,Chordata,Aves
4,4,Ficus concinna,species,Mollusca,Gastropoda
5,5,Raphus (Raphus) cucullatus,species,Chordata,Aves
6,6,Smilodon fatalis,species,Chordata,Mammalia
7,7,Gallotia goliath,species,Chordata,Reptilia
8,8,Dicerorhinus etruscus,species,Chordata,Mammalia
9,9,Dicerorhinus etruscus,species,Chordata,Mammalia
"""


class Tree:
    """(id, name, older names, extinct, groups around it)"""
    def __init__(self, *rows):
        self.id, self.name, self.older, self.gone, self.groups_around = map(list, zip(*rows))
        self.count, self.tip, self.groups = len(rows), [True] * len(rows), {'Mammalia': [], 'Aves': [], 'Gastropoda': []}

    def around(self, i):
        return [(name, '') for name in self.groups_around[i]]


def test_famous_extinct_species_find_their_entry(monkeypatch, tmp_path):
    (tmp_path / 'pbdb_taxa.csv').write_text(DATABASE)
    monkeypatch.setattr(extinct, 'raw', lambda name: str(tmp_path / name))
    beasts, birds = ('Mammalia', 'Chordata'), ('Aves', 'Chordata')
    tree = Tree(
        ('o10', 'Mammuthus primigenius', [], 1, beasts),
        ('o11', 'Fulica newtoni', ['Fulica newtonii'], 1, birds),             # an older spelling
        ('o12', 'Ficus concinna', [], 1, ('Magnoliopsida', 'Tracheophyta')),  # a fig tree, and in the database a snail
        ('o13', 'Raphus cucullatus', [], 1, birds),                           # a subgenus in brackets
        ('p6', 'Smilodon fatalis', [], 1, beasts),
        ('o14', 'Smilodon fatalis', [], 1, beasts),                           # the database's own entry is on the tree
        ('o15', 'Gallotia goliath', [], 1, ('Squamata', 'Chordata')),         # the tree has no class Reptilia
        ('o16', 'Dicerorhinus etruscus', [], 1, beasts),                      # two entries with this name
        ('o17', 'Homo sapiens', [], 0, beasts))
    assert extinct.from_another_list(tree) == {0: 1, 1: 3, 3: 5, 6: 7}
    assert extinct.members(tree) == {1: 0, 3: 1, 5: 3, 6: 4, 7: 6}
    assert extinct.number(tree, 4) == 6 and extinct.number(tree, 8) is None


def test_three_far_islands_share_one_country_code():
    assert [extinct.country(*x) for x in (('SH', '-7.92'), ('SH', '-15.94'), ('SH', '-37.11'), ('UK', '51.5'), ('NA', ''))] == ['AC', 'SH', 'TA', 'GB', 'NA']


def test_a_young_site_called_marine_says_nothing_about_land_animals(monkeypatch):
    """A cave lion and a seal from three sites of the ice ages: a cave, a river, and one that the database calls marine. A land animal in old rock of the sea."""
    places = extinct.pd.DataFrame({'collection_no': ['1', '2', '3', '4'], 'environment': ['cave', 'fluvial indet.', 'marine indet.', 'marine indet.'], 'max_ma': ['0.129', '0.129', '0.129', '70'],
                                   'formation': [''] * 4, 'resin': [''] * 4})
    finds = extinct.pd.DataFrame({'collection_no': [1, 2, 3, 1, 3, 4], 'accepted_no': [7, 7, 7, 8, 8, 9], 'primary_reso': '', 'species_reso': ''})
    monkeypatch.setattr(extinct, 'collections', lambda *columns: places)
    monkeypatch.setattr(extinct, 'read_finds', lambda *columns: finds)
    monkeypatch.setattr(extinct, 'in_use', lambda numbers, where: numbers)
    monkeypatch.setattr(extinct, 'members', lambda t: {7: 0, 8: 1, 9: 2})
    monkeypatch.setattr(extinct, 'on_land', lambda: {7, 9})
    found = {}

    class Facts:
        add = staticmethod(lambda i, key, value, source: found.update({(i, key): value}))
    extinct.rock(Facts, None)
    assert {i: v for (i, key), v in found.items() if key == 'buried'} == {0: 'cave,river', 1: 'cave,sea', 2: 'sea'}


def test_a_fact_is_left_out_for_one_of_two_organisms_with_the_same_name(monkeypatch):
    class Tree:
        name, id, count = ['Annularia', 'Annularia', 'Calamites'], ['p1', 'o2', 'p3'], 3                # a fossil plant, and a snail

        @staticmethod
        def find(name, inside):
            return {'Calamites': (2, 'now')}.get(name, (None, 'none'))
    monkeypatch.setattr(facts, 'curated', lambda name: [dict(name='Annularia', fact='inat', id='p1'), dict(name='Calamites', fact='inat', id='')])
    found = facts.Facts(Tree)
    for i in range(3):
        found.add(i, 'inat', 246514, 'w')
        found.add(i, 'page', 'Annularia', 'w')
    assert [sorted(found.of[i]) for i in range(3)] == [['page'], ['inat', 'page'], ['page']] and found.out == {('p1', 'inat'): 1, ('Calamites', 'inat'): 1}


def test_a_fact_stays_left_out_when_the_species_gets_another_name():
    class Tree:
        name, count = ['Neogale macrodon', 'Loxodonta africana'], 2

        @staticmethod
        def find(name, inside):
            return {'Neovison macrodon': (0, 'before'), 'Loxodonta africana': (1, 'now')}.get(name, (None, 'none'))
    assert set(facts.left_out(Tree, [('Neovison macrodon', 'ate'), ('Loxodonta africana', 'body'), ('Gone from the tree', 'ate')])) == {('Neogale macrodon', 'ate'), ('Loxodonta africana', 'body'), ('Gone from the tree', 'ate')}
