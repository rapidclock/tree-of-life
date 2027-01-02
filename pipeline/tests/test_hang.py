"""Where something hangs when only its group is known, on small invented trees."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from hang import BROAD_GROUP, SPLIT_GROUP, Hang, home, in_order  # noqa: E402


def make(points, groups, split=None):
    """points: (parent, name) of each, or (parent, '') for a point without a name. groups: name -> (rank, name of the group around it). Ids are 1, 2, 3 ... in
    the order of `groups`. Returns the Hang, and the id of each name."""
    at = {name: i + 1 for i, name in enumerate(groups)}
    tax = {at[name]: (name, rank, False, False, at.get(up, 0)) for name, (rank, up) in groups.items()}
    living = dict(parent=[p for p, _ in points], label=[f'ott{at[name]}' if name else '' for _, name in points], unsure={})
    here = {at[name] for _, name in points if name}
    return Hang(living, {o: x for o, x in tax.items() if o in here}, {at[name]: x for name, x in (split or {}).items()}, tax), at


# An order with two families. Aidae is scattered: its genus Aus holds most of it, and Ais a is among the species of the other family, Bidae.
GROUPS = {'Ordo': ('order', ''), 'Aidae': ('family', 'Ordo'), 'Aus': ('genus', 'Aidae'), 'Aus a': ('species', 'Aus'), 'Aus b': ('species', 'Aus'), 'Aus c': ('species', 'Aus'),
          'Ais': ('genus', 'Aidae'), 'Ais a': ('species', 'Ais'), 'Bidae': ('family', 'Ordo'), 'Bus': ('genus', 'Bidae'), 'Bus a': ('species', 'Bus'), 'Bus b': ('species', 'Bus')}
POINTS = [(-1, 'Ordo'), (0, 'Aus'), (1, 'Aus a'), (1, 'Aus b'), (1, 'Aus c'), (0, 'Bidae'), (5, 'Bus'), (6, 'Bus a'), (6, 'Bus b'), (5, 'Ais a')]
#        name, rank, where all of it meets, branch with most of it, share of its members there, share of that branch that belongs to it, members
AIDAE = ('Aidae', 'family', 0, 1, .75, 1., 4)


def test_parents_come_first_again():
    # 1 has moved to 4, and 2 is inside 1. Only these two change their place in the order.
    new, order = in_order([-1, 4, 1, 0, 3, 3], moved={1})
    assert order == [0, 3, 4, 5, 1, 2] and [new[v] for v in order] == [0, 1, 2, 3, 4, 5]
    # the same when nobody says that it has moved: a point comes before its parent
    assert in_order([-1, 4, 1, 0, 3, 3])[1] == order


def test_what_is_taken_out_takes_everything_inside_along():
    new, order = in_order([-1, 0, 1, 1, 0], out={1})
    assert new == [0, -1, -1, -1, 1] and order == [0, 4]


def test_the_smallest_branch_with_most_points():
    parent = [-1, 0, 1, 1, 1, 1, 1, 0, 7]         # 0(1(2 3 4 5 6) 7(8))
    assert home(parent, [2, 3, 4]) == 1
    assert home(parent, [2, 3, 4, 5, 8]) == 1       # four of five are in branch 1
    assert home(parent, [2, 3, 4, 8]) == 0          # three of four are not enough


def test_a_group_with_a_point_of_its_own():
    hang, at = make(POINTS, GROUPS)
    assert hang.group(at['Bidae']) == (5, BROAD_GROUP)
    assert hang.group(at['Aidae']) is None
    assert hang.around(at['Ais']) == (0, BROAD_GROUP, at['Ordo'])          # the family has no point, so the order


def test_a_family_that_is_mostly_one_genus_gets_a_point_around_it():
    hang, at = make(POINTS, GROUPS, {'Aidae': AIDAE})
    point, why = hang.group(at['Aidae'])
    assert why == SPLIT_GROUP and point == len(POINTS) and hang.label[point] == ''
    assert hang.parent[point] == 0 and hang.parent[1] == point                     # the order > the new point > genus Aus
    assert hang.group(at['Aidae']) == (point, why) and hang.wrapped == {1: point}    # only one such point
    v = hang.add(99, ('Aes', 'genus', False, False, at['Aidae']), point, why)
    assert hang.parent[v] == point and hang.here[99] == v and hang.unsure == {v: SPLIT_GROUP}


def test_nothing_hangs_inside_a_strange_genus():
    # all that is left of family Aidae is a species that studies put into genus Bus
    points = [(-1, 'Ordo'), (0, 'Bidae'), (1, 'Bus'), (2, 'Bus a'), (2, 'Ais a')]
    hang, at = make(points, GROUPS, {'Aidae': ('Aidae', 'family', 4, 4, 1., 1., 1)})
    assert hang.group(at['Aidae']) == (1, SPLIT_GROUP) and not hang.wrapped


def test_one_stray_species_does_not_pull_a_genus_to_the_root():
    # genus Bus has one member far away, so it "meets" at the order. Its family says more.
    points = [(-1, 'Ordo'), (0, 'Bidae'), (1, 'Bus a'), (0, 'Bus b')]
    hang, at = make(points, GROUPS, {'Bus': ('Bus', 'genus', 0, 1, .5, .6, 2)})
    assert hang.group(at['Bus']) == (1, SPLIT_GROUP)


def test_a_genus_with_families_inside_is_none():
    # Open Tree calls half of the centipedes a genus
    groups = {'Ordo': ('order', ''), 'Epimorpha': ('genus', 'Ordo'), 'Aidae': ('family', 'Epimorpha'), 'Aus': ('genus', 'Aidae'), 'Aus a': ('species', 'Aus')}
    hang, at = make([(-1, 'Ordo'), (0, 'Epimorpha'), (1, 'Aidae'), (2, 'Aus'), (3, 'Aus a')], groups)
    assert not hang.is_low(at['Epimorpha']) and hang.is_low(at['Aus'])
    assert hang.top(4) == 3 and hang.outside(4) == 2
    assert hang.top(4, but='Aus') == 4                                              # within genus Aus itself, the species


def test_the_place_that_says_more():
    hang, _ = make(POINTS, GROUPS)
    order, family, genus = (0, BROAD_GROUP), (5, BROAD_GROUP), (1, BROAD_GROUP)
    assert hang.smaller(order, family) == hang.smaller(family, order) == family
    assert hang.smaller(family, genus) == family                                    # neither is inside the other
    assert hang.smaller(None, family) == hang.smaller(family, None) == family
