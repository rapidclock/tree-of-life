"""The rules that link TimeTree's splits to this tree and choose a date, on small invented trees."""
import gzip
import os
import sys
from types import SimpleNamespace

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import timetree  # noqa: E402
from timetree import FOSSIL, KEY, KEY_WINS, ORDER, PUBLISHED, TIMETREE, USED, TimeTree, calculated, check, choose, match, repeated, sizes, table, varints  # noqa: E402


def public(parent, **more):
    parent = np.array(parent)
    n = len(parent)
    kids = np.bincount(parent[1:], minlength=n)
    base = dict(kind=np.zeros(n, int), age=np.full(n, np.nan), studies=np.zeros(n, int), first=np.full(n, np.nan), uncertain=np.zeros(n, int))
    for name, some in more.items():
        for v, x in some.items():
            base[name][v] = x
    return SimpleNamespace(n=n, parent=parent, size=sizes(parent), kids=kids, **base)


def times(tmp_path, text):
    path = tmp_path / 'tree.nwk'
    path.write_text(text)
    return TimeTree(str(path))


def by_name(t, *names):
    return {t.label.index(x): v for v, x in names}


def test_reads_names_ages_and_evened_out_dates(tmp_path):
    t = times(tmp_path, "((A_a:3,'B b (in: clams)':3)'TT2':2,('C''s':5,D_d:5)'TT3':0)'TT1';")
    assert sorted(t.label) == ['A a', 'B b (in: clams)', "C's", 'D d', 'TT1', 'TT2', 'TT3']
    at = {x: i for i, x in enumerate(t.label)}
    assert [round(float(t.age[at[x]]), 6) for x in ('TT1', 'TT2', 'TT3', 'A a')] == [5, 3, 5, 0]
    assert [bool(t.even[at[x]]) for x in ('TT1', 'TT2', 'TT3')] == [True, False, True]


def test_reads_the_notes_behind_splits(tmp_path):
    note = '[&&NHX:node_id=TT{}:precomputed_ci_low={}:precomputed_ci_high={}:study_count={}]'
    t = times(tmp_path, f"((A:1[&&NHX:tip_id=TT8:ncbi_taxid=5],'B:c (d)':1)'TT3':2{note.format(3, 0.5, '1.5:display_ci_low=0.5', 6)},C:3)TT1{note.format(1, 0, 0, 0)};")
    assert sorted(t.label) == ['A', 'B:c (d)', 'C', 'TT1', 'TT3']
    assert t.age[t.label.index('TT3')] == 1
    assert t.studies == {'TT3': (.5, 1.5, 6), 'TT1': (0, 0, 0)}
    assert times(tmp_path, '(A:1,B:1)TT1;').studies == {}


def test_a_date_without_a_study_gives_way_to_studies(tmp_path):
    tree = public([-1, 0, 1, 1, 0], kind={0: KEY, 1: PUBLISHED}, age={0: 100, 1: 80}, studies={1: 1})
    note = '[&&NHX:node_id=TT2:precomputed_ci_low=0:precomputed_ci_high=0:study_count={}]'
    for number, winner in ((0, (PUBLISHED, 80.)), (1, (TIMETREE, 50.))):
        t = times(tmp_path, f'((A:50,B:50)TT2:50{note.format(number)},C:100)TT1;')
        assert choose(tree, t, {v: t.label.index(f'TT{v + 1}') for v in range(2)}, {})[0][1] == winner


def test_a_split_belongs_to_the_split_with_the_same_members(tmp_path):
    # here: 0(1(2 3) 4(5 6)). TimeTree puts 4's species 5 next to 2 and 3.
    tree = public([-1, 0, 1, 1, 0, 4, 4])
    t = times(tmp_path, '(((A:1,B:1)TT3:1,C:2)TT2:1,D:3)TT1;')
    got = match(tree, t, by_name(t, (2, 'A'), (3, 'B'), (5, 'C'), (6, 'D')))
    assert {v: t.label[x] for v, x in got.items()} == {0: 'TT1', 1: 'TT3'}


def test_one_misplaced_species_does_not_hide_a_large_group(tmp_path):
    # 40 species in two halves on one branch, and one outside. TimeTree has the outsider deep inside.
    parent = [-1, 0, 1] + [2] * 20 + [1] + [23] * 20 + [0, 0]
    tree = public(parent)
    half = [','.join(f'S{v}:1' for v in some) for some in (range(3, 23), range(24, 44))]
    t = times(tmp_path, f'((({half[0]},S44:1)TT3:1,({half[1]})TT4:1)TT2:1,S45:3)TT1;')
    links = by_name(t, *[(v, f'S{v}') for v in [*range(3, 23), *range(24, 46)]])
    assert {v: t.label[x] for v, x in match(tree, t, links).items()} == {0: 'TT1', 1: 'TT2', 2: 'TT3', 23: 'TT4'}


def test_a_group_that_only_looks_alike_is_not_taken(tmp_path):
    # Here species 24 splits first from the other 21. TimeTree has it far away, so it says nothing about that first split.
    tree = public([-1, 0, 1] + [2] * 21 + [1, 0])
    t = times(tmp_path, f"(({','.join(f'S{v}:1' for v in range(3, 24))})TT2:2,(S24:1,S25:1)TT3:2)TT1;")
    links = by_name(t, *[(v, f'S{v}') for v in [*range(3, 26)]])
    assert {v: t.label[x] for v, x in match(tree, t, links).items()} == {0: 'TT1', 2: 'TT2'}


def test_a_species_of_unknown_place_does_not_hide_the_branches_of_its_genus(tmp_path):
    # here: 0(1(2(3 4) 5 6) 7), where species 6 hangs from genus 1 because its place in there is not known. TimeTree knows that it is closest to 3.
    parent, tree = [-1, 0, 1, 2, 2, 1, 1, 0], '((((A:1,F:1)TT4:1,B:2)TT3:1,C:3)TT2:1,D:4)TT1;'
    t = times(tmp_path, tree)
    links = by_name(t, (3, 'A'), (4, 'B'), (5, 'C'), (6, 'F'), (7, 'D'))
    found = lambda **more: {v: t.label[x] for v, x in match(public(parent, **more), t, links).items()}
    assert found() == {0: 'TT1', 1: 'TT2'}                              # as if 6 were known to be outside of branch 2
    assert found(uncertain={6: 1}) == {0: 'TT1', 1: 'TT2', 2: 'TT3'}


def test_a_species_of_unknown_place_still_belongs_to_its_genus(tmp_path):
    # TimeTree has species 5 outside of the other two, or far away from its genus 1. Then the split of the other two is not the first one of the genus.
    tree = public([-1, 0, 1, 2, 2, 1, 0], uncertain={5: 1})             # 0(1(2(3 4) 5) 6)
    for text, want in (('(((A:1,B:1)TT3:1,C:2)TT2:1,D:3)TT1;', {0: 'TT1', 1: 'TT2', 2: 'TT3'}), ('((A:1,B:1)TT3:2,(C:1,D:1)TT2:2)TT1;', {0: 'TT1', 2: 'TT3'})):
        t = times(tmp_path, text)
        assert {v: t.label[x] for v, x in match(tree, t, by_name(t, (3, 'A'), (4, 'B'), (5, 'C'), (6, 'D'))).items()} == want
    # Species 6 is in the same branch of TimeTree, but is no member of genus 1. So this branch is not the genus.
    tree = public([-1, 0, 1, 2, 2, 1, 0, 0], uncertain={5: 1})
    t = times(tmp_path, '(((A:1,B:1)TT3:1,(C:1,D:1)TT4:1)TT2:1,E:3)TT1;')
    assert {v: t.label[x] for v, x in match(tree, t, by_name(t, (3, 'A'), (4, 'B'), (5, 'C'), (6, 'D'), (7, 'E'))).items()} == {0: 'TT1', 2: 'TT3'}


def test_an_added_genus_can_belong_anywhere_in_its_family(tmp_path):
    # 0(1(2(3 4) 5(6 7)) 8): family 1, whose genus 5 was added. TimeTree has the genus between 3 and 4, and species 7, also of unknown place, next to 6.
    parent, uncertain = [-1, 0, 1, 2, 2, 1, 5, 5, 0], {5: 1, 7: 1}
    t = times(tmp_path, '(((A:2,(C:1,D:1)TT4:1)TT3:1,B:3)TT2:1,E:4)TT1;')
    links = by_name(t, (3, 'A'), (4, 'B'), (6, 'C'), (7, 'D'), (8, 'E'))
    got = {v: t.label[x] for v, x in match(public(parent, uncertain=uncertain), t, links).items()}
    assert got == {0: 'TT1', 1: 'TT2', 5: 'TT4'}                        # 2 would be TT2 as well, but one split of TimeTree is one split here


def test_order_of_trust(tmp_path):
    # a chain of splits 0 > 1 > 2 > 3 > 4, each with one species beside it
    tree = public([-1, 0, 1, 2, 3, 4, 4, 3, 2, 1, 0], kind={0: KEY, 2: PUBLISHED, 3: PUBLISHED}, age={0: 100, 2: 70, 3: 20}, studies={2: 5, 3: 1}, first={9: 60})
    t = times(tmp_path, '(((((A:10,B:10)TT5:20,C:30)TT4:25,D:55)TT3:3,E:58)TT2:52,F:110)TT1;')
    same = {v: t.label.index(f'TT{v + 1}') for v in range(5)}
    used, why = choose(tree, t, same, {})
    # 0 is checked by hand. 1 has a fossil of 60 on it, so 58 cannot be. 2: TimeTree's 55, not the other studies' 70.
    assert used == {0: (KEY, 100.), 2: (TIMETREE, 55.), 3: (TIMETREE, 30.), 4: (TIMETREE, 10.)}
    assert why == {0: KEY_WINS, 1: FOSSIL, 2: USED, 3: USED, 4: USED}
    check(tree, used)


def test_evened_out_dates_give_way_to_studies(tmp_path):
    tree = public([-1, 0, 1, 2, 2, 1, 0], kind={0: KEY, 1: PUBLISHED}, age={0: 100, 1: 80}, studies={1: 2})
    t = times(tmp_path, '(((A:50,B:50)TT3:0,C:50)TT2:50,D:100)TT1;')
    same = {v: t.label.index(f'TT{v + 1}') for v in range(3)}
    used, why = choose(tree, t, same, {})
    assert used == {0: (KEY, 100.), 1: (PUBLISHED, 80.), 2: (TIMETREE, 50.)}
    assert why == {0: KEY_WINS, 1: ORDER, 2: USED}


def listed(tmp_path, monkeypatch, *rows):
    """A table of ages by split, and a taxonomy in which 21 is a subspecies of species 2, and 31 one of a species that is not in the tree."""
    (tmp_path / 'taxonomy.tsv').write_text('uid\t|\tparent_uid\t|\tname\t|\trank\t|\tsource\n' + ''.join(
        f'{no}\t|\t{up}\t|\tname\t|\t{rank}\t|\tsource\n' for no, up, rank in ((2, 1, 'species'), (21, 2, 'subspecies'), (31, 30, 'variety'), (30, 1, 'species'))))
    monkeypatch.setattr(timetree, 'raw', lambda *parts: str(tmp_path / parts[-1]))
    path = tmp_path / 'table.csv.gz'
    with gzip.open(path, 'wt') as f:
        f.write('open_tree_point,age_ma\n' + ''.join(f'{a},{b}\n' for a, b in rows))
    return str(path)


def test_finds_the_splits_of_a_table(tmp_path, monkeypatch):
    # 0(1(2 3) 4), with Open Tree's ids 9 for split 1, and 2, 3 and 4 for the species
    tree = public([-1, 0, 1, 1, 0], kind={0: KEY}, age={0: 100})
    tree.id = [0, 9, 2, 3, 4]
    path = listed(tmp_path, monkeypatch, ('ott9', 5), ('mrcaott3ott4', 80), ('mrcaott3ott21', 6), ('mrcaott3ott31', 7), ('ott2', 8), ('ott77', 9))
    assert list(table(tree, path)) == [(1, 5.), (0, 80.), (1, 6.)]
    assert calculated(tree, path) == {1: 6.}         # split 0 has a date


def test_leaves_out_single_dates_that_repeat_a_doubtful_one(tmp_path):
    tree = '(((({}:5,B:5)TT5:5{},C:10)TT4:10{},D:20)TT3:10{},E:30)TT1;'
    note = '[&&NHX:node_id=TT{}:precomputed_ci_low=0:precomputed_ci_high=0:study_count={}]'
    t = times(tmp_path, tree.format('A', note.format(5, 1), note.format(4, 2), note.format(3, 1)))
    same = {v: t.label.index(f'TT{n}') for v, n in ((1, 3), (2, 4), (3, 5))}
    # the same date and one study; the same date but two studies; another date; a split that TimeTree does not have
    assert repeated(t, same, [(3, 5.02), (2, 10.), (1, 21.), (0, 30.)]) == {3}


def test_numbers_are_packed_in_seven_bits():
    assert varints([0, 127, 128, 300]) == bytes([0, 127, 128, 1, 172, 2])
