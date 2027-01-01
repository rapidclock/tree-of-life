"""Reading dated trees of Open Tree, on small invented ones."""
import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dated_trees import Dated, ages, join, plain, read  # noqa: E402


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
