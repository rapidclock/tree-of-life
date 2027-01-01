"""The corrections of Open Tree's tree: the rules on a small invented tree, and the table itself."""
import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import regroup  # noqa: E402
from common import DIGITS, catalogue_number, curated  # noqa: E402
from hang import BROAD_GROUP, SPLIT_GROUP  # noqa: E402

NEW = catalogue_number('CTSGW')
TAX = {1: ('Insecta', 'class', 0), 2: ('Orthoptera', 'order', 1), 3: ('Gryllus', 'genus', 2), 4: ('Gryllus campestris', 'species', 3), 5: ('Gryllus niger', 'species', 3),
       6: ('Psocodea', 'order', 1), 7: ('Nirmus', 'genus', 6), 8: ('Nirmus a', 'species', 7), 9: ('Nirmus b', 'species', 7),
       10: ('Acheta', 'genus', 2), 11: ('Acheta x', 'species', 10), 12: ('Acheta y', 'species', 10), NEW: ('Novus', 'genus', 2)}
TAX = {o: (name, rank, False, False, up) for o, (name, rank, up) in TAX.items()}


def correct(monkeypatch, points, *rows):
    """points: (parent, id). Returns id -> ids around it, and why places are uncertain."""
    empty = dict.fromkeys(('name', 'was', 'genus', 'catalogue', 'around', 'now'), '')
    monkeypatch.setattr(regroup, 'curated', lambda name: [{**empty, **r} for r in rows])
    parent, label, unsure = regroup.regroup([p for p, _ in points], [f'ott{o}' if o else '' for _, o in points], TAX)
    assert all(p < v for v, p in enumerate(parent))
    out = {}
    for v, l in enumerate(label):
        line, u = [], parent[v]
        while u >= 0:
            line.append(regroup.ott(label[u]))
            u = parent[u]
        if regroup.ott(l):
            out[regroup.ott(l)] = line
    return out, unsure


# insects(crickets(Gryllus(campestris)) lice(Nirmus(a b niger)))
LICE = [(-1, 1), (0, 2), (1, 3), (2, 4), (0, 6), (4, 7), (5, 8), (5, 9), (5, 5)]


def test_a_cricket_among_the_lice_goes_to_its_genus(monkeypatch):
    here, unsure = correct(monkeypatch, LICE, dict(what='species', ids='5', genus='3'))
    assert here[5] == [3, 2, 1] and here[8] == [7, 6, 1]
    assert unsure == {5: BROAD_GROUP}
    # a species that is there already stays
    assert correct(monkeypatch, LICE, dict(what='species', ids='4', genus='3'))[1] == {}


def test_a_genus_that_open_tree_does_not_have_is_added(monkeypatch):
    here, unsure = correct(monkeypatch, LICE, dict(what='species', ids='5', catalogue='CTSGW', around='2'))
    assert here[5] == [NEW, 2, 1] and unsure == {NEW: BROAD_GROUP, 5: BROAD_GROUP}


def test_a_genus_without_a_point_of_its_own(monkeypatch):
    # Acheta is not one branch: two of its species are in one without a name, between others
    points = [(-1, 1), (0, 2), (1, 0), (2, 11), (2, 12), (2, 4), (0, 6), (6, 8), (6, 5)]
    here, unsure = correct(monkeypatch, points, dict(what='species', ids='5', genus='10'))
    assert here[5] == [0, 2, 1] and unsure == {5: SPLIT_GROUP}


def test_nothing_new_hangs_inside_a_strange_genus(monkeypatch):
    # all crickets here are in genus Gryllus. A new genus of crickets hangs beside it, not inside.
    points = [(-1, 1), (0, 3), (1, 4), (1, 0), (3, 5), (0, 6), (5, 11), (5, 8)]
    here, unsure = correct(monkeypatch, points, dict(what='species', ids='11', catalogue='CTSGW', around='2'))
    assert here[11] == [NEW, 1] and unsure[NEW] == SPLIT_GROUP


def test_a_whole_group_moves_and_keeps_its_branches(monkeypatch):
    here, unsure = correct(monkeypatch, [(-1, 1), (0, 2), (1, 4), (0, 6), (3, 8), (3, 10), (5, 11), (5, 12)], dict(what='group', ids='10', around='2'))
    assert here[10] == [2, 1] and here[11] == here[12] == [10, 2, 1] and unsure == {10: BROAD_GROUP}


def test_copies_old_names_and_extinct_species_are_taken_out(monkeypatch):
    here, unsure = correct(monkeypatch, LICE, dict(what='twice', ids='5'), dict(what='old', ids='4'))
    assert set(here) == {1, 6, 7, 8, 9}             # the crickets are empty now, so they went as well
    assert unsure == {}
    assert regroup.not_again() == {4, 5}            # nothing puts them back later, even if a list calls them living species
    here, unsure = correct(monkeypatch, LICE, dict(what='extinct', ids='5'))
    assert set(here) == {1, 2, 3, 4, 6, 7, 8, 9} and unsure == {}
    assert regroup.not_again() == {5}
    correct(monkeypatch, LICE, dict(what='species', ids='5', genus='3'))
    assert regroup.not_again() == set()             # it only moved


def test_a_genus_that_is_there_twice_gives_its_species_to_the_one_that_stays(monkeypatch):
    # Nirmus is a wrong copy here: its species go to Gryllus, and the empty group around it goes as well
    here, unsure = correct(monkeypatch, LICE, dict(what='twice', ids='7', genus='3'))
    assert set(here) == {1, 2, 3, 4, 5, 8, 9} and here[8] == here[9] == here[5] == [3, 2, 1]
    assert unsure == {5: BROAD_GROUP, 8: BROAD_GROUP, 9: BROAD_GROUP}
    # one of its species is an old name, and goes
    here, unsure = correct(monkeypatch, LICE, dict(what='twice', ids='7', genus='3'), dict(what='old', ids='9'))
    assert set(here) == {1, 2, 3, 4, 5, 8} and here[8] == [3, 2, 1]


# ---------- the table ----------

def test_the_table_is_complete():
    rows = curated('wrong_group.csv')
    assert {r['what'] for r in rows} == {'extinct', 'group', 'name', 'old', 'species', 'twice'}
    moved = collections.Counter(x for r in rows for x in r['ids'].split())
    assert [x for x, k in moved.items() if k > 1] == []                     # nothing goes to two places
    for r in rows:
        assert r['name'] and all(x.isdigit() for x in r['ids'].split()) and r['ids'] and r['was'], r
        assert not r['genus'] or r['genus'].isdigit(), r
        assert set(r['catalogue']) <= set(DIGITS), r
        if r['what'] == 'group':
            assert r['around'].isdigit(), r
        if r['what'] == 'species':
            assert r['genus'] or r['catalogue'] and r['around'], r          # an existing genus, or a new one with the group around it


def test_a_genus_moves_to_one_place():
    around = collections.defaultdict(set)
    for r in curated('wrong_group.csv'):
        if r['what'] == 'species' and r['around']:
            around[r['genus'] or r['catalogue']].add(r['around'])
    assert {g: x for g, x in around.items() if len(x) > 1} == {}
