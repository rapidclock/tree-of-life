"""Which name of the Paleobiology Database a point of the tree gets. Made-up trees of a few groups."""
import types

import match
import place

SEALS, FAMILY, SNAILS, TERMITES, PLANTS = 1, 2, 3, 4, 5
groups = types.SimpleNamespace(g={
    SEALS: ['Pinnipedia', 'unranked clade'], FAMILY: ['Phocoidea', 'superfamily'], SNAILS: ['Eocypraeidae', 'family'],
    TERMITES: ['Isoptera', 'unranked clade'], PLANTS: ['Moraceae', 'family']})


def names(spot, step, living=(), split={}):
    return dict(place.group_names(groups, spot, step, set(living), split))


def split(name, main, members):
    """A group that is not a point of the living tree, see split_groups.py."""
    return {9: (name, 'family', main, main, 1., 1., members)}


def test_a_rank_comes_before_a_group_without_one():
    assert names({SEALS: 70, FAMILY: 70}, {SEALS: 1, FAMILY: 1}) == {(70, 1): [FAMILY, SEALS]}


def test_the_point_itself_and_the_line_above_it_are_told_apart():
    assert names({SEALS: 70, FAMILY: 70}, {SEALS: 0, FAMILY: 1}) == {(70, 0): [SEALS], (70, 1): [FAMILY]}


def test_a_name_of_a_living_group_is_not_used_again():
    assert names({TERMITES: 70}, {TERMITES: 1}, living=['Isoptera']) == {}


def test_a_group_that_is_not_one_branch_names_only_the_branch_with_most_members():
    assert names({PLANTS: 70}, {PLANTS: 1}, split=split('Moraceae', 70, 1594)) == {(70, 1): [PLANTS]}
    assert names({PLANTS: 80}, {PLANTS: 1}, split=split('Moraceae', 70, 1594)) == {}


def test_a_single_living_kind_does_not_take_the_name_from_the_fossils():
    """One species of this family is alive. Its genus is point 80, and the family with all fossils is on the line above."""
    assert names({SNAILS: 80}, {SNAILS: 3}, split=split('Eocypraeidae', 81, 1)) == {(80, 3): [SNAILS]}


# A made-up tree of birds. Point 1 holds them all: 2 with the cotingas (4, 5) and 3 with the finches (6 to 11). Point 12 is a fern.
PARENT = [-1, 0, 1, 1, 2, 2, 3, 3, 3, 3, 3, 3, 0]


def only_a_part(found, spot, above):
    """found: group -> its living point. above: group -> the groups around it."""
    some = types.SimpleNamespace(above=lambda t: above.get(t, []))
    return place.only_a_part(some, {t: (v, 1, 0) for t, v in found.items()}, spot, PARENT)


def test_a_name_that_would_stand_at_a_small_part_of_its_group_is_left_out():
    """Passeres (1) has the cotingas (2) and the finches (3). Its point holds only the cotingas."""
    found, above = {2: 2, 3: 3}, {2: [1], 3: [1]}
    assert only_a_part(found, {1: 2}, above) == {1}
    assert only_a_part(found, {1: 3}, above) == set()           # six of eight species
    assert only_a_part(found, {1: 1}, above) == set()


def test_parts_inside_each_other_count_once():
    found, above = {2: 2, 3: 3, 4: 6, 5: 7}, {2: [1], 3: [1], 4: [3, 1], 5: [3, 1]}
    assert only_a_part(found, {1: 2}, above) == {1}


def test_a_larger_group_around_the_point_counts_as_a_part():
    """The single tegu (point 4) whose genus (1) has another living species beside it."""
    assert only_a_part({2: 2}, {1: 4}, {2: [1]}) == {1}


def test_one_wrong_match_among_many_parts_does_not_count():
    """Eleven groups of cotingas, and one whose name means all birds in the living tree."""
    found = {t: 2 for t in range(20, 31)} | {40: 1}
    above = {t: [1] for t in found}
    assert only_a_part(found, {1: 2}, above) == set()
    assert only_a_part({20: 2, 40: 1}, {1: 2}, above) == {1}
