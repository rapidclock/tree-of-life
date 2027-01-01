"""Reading dated trees of Open Tree, on small invented ones."""
import math
import os
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dated_trees import Dated, Names, ages, join, links_of, plain, read  # noqa: E402


def study(lines, names):
    """A study as Open Tree's service sends it. lines: (from, to, length). names: tip -> (name, Open Tree id)."""
    points = dict.fromkeys(p for line in lines for p in line[:2])
    meta = lambda name, no: [{'@property': 'ot:originalLabel', '$': name}, {'@property': 'ot:ottId', '$': no}]
    return dict(otus=dict(otu=[{'@id': f'otu {p}', 'meta': meta(*x)} for p, x in names.items()]),
                trees=dict(tree={'@id': 'tree1', 'node': [{'@id': p, **({'@otu': f'otu {p}'} if p in names else {})} for p in points],
                                 'edge': [{'@source': a, '@target': b, '@length': n} for a, b, n in lines]}))


def test_a_tree_of_living_species():
    t = read(study([('root', 'a', 10), ('root', 'x', 4), ('x', 'b', 6), ('x', 'c', 6.001)], dict(a=('A one', 1), b=('B two', 2), c=('C three', 0))), 'tree1')
    assert t.parent.tolist() == [-1, 0, 0, 2, 2] and t.tips == {1: ('A one', 1), 3: ('B two', 2), 4: ('C three', 0)}
    assert t.age[:3] == pytest.approx([10, 0, 6], abs=.001) and t.size.tolist() == [5, 1, 3, 1, 1]
    with pytest.raises(SystemExit):
        read(study([('root', 'a', 10)], dict(a=('A one', 1))), 'tree2')


def test_a_split_has_an_age_only_where_its_lines_end_today():
    # root > (a, b, x > (c, d), y > (e, f)). The line to y is 5 too long, so neither y nor the root has a clear age
    parent, depth = [-1, 0, 0, 0, 3, 3, 0, 6, 6], [0, 10, 10, 6, 10, 10, 11, 15, 15]
    got = ages(parent, depth)
    assert [math.isnan(got[v]) for v in (0, 3, 6)] == [True, False, True] and got[3] == 4
    # a tree with extinct species: counted from its latest tip
    assert ages(parent, depth, True).tolist() == [15, 5, 5, 9, 5, 5, 4, 0, 0]


def test_a_tree_in_parts_is_joined():
    whole = Dated([-1, 0, 0], {1: ('Aus', 0), 2: ('Bales', 0)}, [30, 10, 20])
    some = Dated([-1, 0, 1, 1, 0], {2: ('Aus one', 1), 3: ('Aus two', 2), 4: ('Bales', 0)}, [30, 10, 0, 0, 20])
    others = Dated([-1, 0, 1, 1, 0], {2: ('Bus one', 3), 3: ('Bus two', 4), 4: ('Aus', 0)}, [30, 20, 0, 0, 10])
    t = join({'whole': whole, 'some': some, 'others': others}, 'whole', {'some': 'Aus', 'others': 'Bales'})
    assert t.parent.tolist() == [-1, 0, 1, 1, 0, 4, 4] and t.age.tolist() == [30, 10, 0, 0, 20, 0, 0]
    assert {v: no for v, (_, no) in t.tips.items()} == {2: 1, 3: 2, 5: 3, 6: 4}
    with pytest.raises(SystemExit):
        join({'whole': whole, 'some': Dated([-1, 0, 0], {1: ('Aus one', 1), 2: ('Aus two', 2)}, [12, 0, 0])}, 'whole', {'some': 'Aus'})


def test_names_to_look_for():
    assert plain('Poales_Mayacaceae_Mayaca_fluviatilis') == ['Mayaca fluviatilis']
    assert plain("'Rana temporaria temporaria 12'") == ['Rana temporaria temporaria', 'Rana temporaria']
    assert plain('Rana') == []


def test_finds_a_species_under_another_name_or_number(tmp_path, monkeypatch):
    (tmp_path / 'synonyms.tsv').write_text('name\t|\tuid\t|\ttype\n' + ''.join(f'{name}\t|\t{no}\t|\tsynonym\n' for name, no in (('Bus prior', 2), ('Bus gone', 9), ('Aus one', 2))))
    monkeypatch.setattr('dated_trees.raw', lambda *parts: str(tmp_path / parts[-1]))
    # 9 is an older name of 2, which stands for it now. 21 is a subspecies of 9.
    tree = SimpleNamespace(at={1: 10, 2: 20, 3: 30}, same={9: 2}, also={'Bus two': ['Bus second'], 'Cus three': ['Aus one']})
    tax = {1: ('Aus one', 'species', True, False, 0), 2: ('Bus two', 'species', True, False, 0), 3: ('Cus three', 'species', True, False, 0), 21: ('Bus gone minor', 'subspecies', True, False, 9)}
    names = Names(tree, tax, {'Aus one', 'Bus two', 'Bus second', 'Bus prior', 'Bus gone', 'Bus none'})
    assert [names.find(*x) for x in (('', 1), ('', 9), ('', 21), ('Bus_two', 0), ('Bus second', 0), ('Bus prior', 77), ('Bus gone', 0))] == \
        [(10, 0), (20, 2), (20, 2), (20, 1), (20, 2), (20, 2), (20, 2)]
    assert names.find('Aus one', 0) == (10, 1)      # its own name counts more than another name of Cus three
    assert names.find('Bus none', 0)[0] is None
    # Two tips can be the same species now. Its own number counts most, then its own name, and only then an older name, wherever they stand in the study.
    assert links_of(names, {1: ('Bus second', 0), 2: ('Aus one', 0), 3: ('Bus two', 0), 4: ('Bus none', 0)}) == {3: 20, 2: 10}
    assert links_of(names, {1: ('Bus gone', 9), 2: ('Bus two', 0), 3: ('Bus two 2', 2)}) == {3: 20}
    assert links_of(names, {1: ('Bus prior', 0), 2: ('Bus second', 0)}) == {1: 20}
