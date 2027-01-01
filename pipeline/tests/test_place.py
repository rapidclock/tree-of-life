"""Which name of the Paleobiology Database a point of the tree gets. Made-up trees of a few groups."""
import types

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
