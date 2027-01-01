"""Which published dates are used, on small invented tables."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dates  # noqa: E402
from common import curated  # noqa: E402
from dates import DOUBTFUL, SECOND_TREE, USED, WHOLE_STUDY, age_limits, doubtful, judge, organisms, outside_genera, study_ages, together  # noqa: E402

LEFT_OUT = [dict(dict.fromkeys(('tree', 'split', 'second_tree'), ''), **r) for r in (
    dict(study='two', tree='tree2', second_tree='yes'),
    dict(study='single', tree='tree1', split='ott5'))]
LIMITS = {('young', True): (20, math.inf), ('young', False): (5, 20)}


def tables(monkeypatch, **more):
    files = {'date_studies_left_out.csv': [dict(study='all')], 'dates_left_out.csv': LEFT_OUT, 'dated_trees.csv': [], **more}
    monkeypatch.setattr(dates, 'curated', files.get)
    monkeypatch.setattr(dates, 'study_year', lambda s: (2000, s))


def test_what_happens_to_a_date(monkeypatch):
    tables(monkeypatch)
    say = judge({'family'}, LIMITS)
    assert say('family', 'all@tree1', 50) == WHOLE_STUDY
    # a study that is used between two ages only. Inside genera these can be others
    assert [say('family', 'young@tree1', age) for age in (19.9, 20, 300)] == [DOUBTFUL, USED, USED]
    assert [say('genus', 'young@tree1', age) for age in (4.9, 5, 19.9, 20)] == [DOUBTFUL, USED, USED, DOUBTFUL]
    # one of two trees, and one single date
    assert [say('family', f'two@{t}', 9) for t in ('tree1', 'tree2')] == [USED, SECOND_TREE]
    assert [say(*x, 9) for x in (('ott5', 'single@tree1'), ('ott6', 'single@tree1'), ('ott5', 'single@tree2'))] == [DOUBTFUL, USED, USED]


def test_limits_from_the_table(monkeypatch):
    rows = [dict(study='a', where='everywhere', **{'from': '2', 'to': ''}), dict(study='b', where='outside genera', **{'from': '', 'to': '50'}),
            dict(study='b', where='inside genera', **{'from': '5', 'to': '20'})]
    tables(monkeypatch, **{'date_limits.csv': rows})
    assert age_limits() == {('a', True): (2, math.inf), ('a', False): (2, math.inf), ('b', True): (0, 50), ('b', False): (5, 20)}


def test_the_date_of_a_study(monkeypatch):
    tables(monkeypatch, **{'dated_trees.csv': [dict(study='later', dates_from='first'), dict(study='first', dates_from='')]})
    rows = {'family': [('two@tree1', 40.), ('two@tree2', 80.), ('young@tree1', 5.), ('all@tree1', 7.), ('good@tree1', 30.), ('good@tree2', 34.), ('copy@tree1', 40.01)],
            'genus': [('young@tree1', 90.)], 'order': [('later@joined', 101.), ('first@tree1', 100.)], 'class': [('later@joined', 201.)]}
    # The middle of a study's own trees. "two" repeats the age of "copy", and "later" has its older dates from "first", so each pair counts once
    assert study_ages(rows, judge({'family'}, LIMITS)) == {'family': {'copy': 40.01, 'good': 32.}, 'order': {'first': 100.}, 'class': {'later': 201.}}


def test_dates_read_in_a_paper_join_the_others():
    by_hand = {'pines': [('paper', 99., (83., 116.)), ('tree', 76., None)], 'new': [('paper', 5., None)]}
    assert together({'pines': {'tree': 70., 'old': 75.}, 'oaks': {'old': 50., 'tree': 60.}}, by_hand) == {
        'pines': (76., {'tree': 76., 'old': 75., 'paper': 99.}, {'paper': (83., 116.)}),
        'oaks': (55., {'old': 50., 'tree': 60.}, {}),
        'new': (5., {'paper': 5.}, {})}


def test_doubtful_dates_are_passed_on_unless_a_good_study_says_the_same(monkeypatch):
    tables(monkeypatch)
    rows = {'a': [('young@tree1', 4.), ('good@tree1', 9.)], 'b': [('young@tree1', 4.), ('good@tree1', 4.02)],
            'c': [('two@tree2', 4.)], 'd': [('all@tree1', 4.)], 'e': [('young@tree1', 4.), ('two@tree2', 4.)]}
    assert list(doubtful(rows, judge(set(), LIMITS))) == [('a', 4.), ('e', 4.)]


def test_splits_outside_genera(monkeypatch):
    # life > family > (genus > (split > (species, species)), split > (genus with one branch > species, species))
    label = ['ott1', 'ott2', 'ott3', 'mrcaott4ott5', 'ott4', 'ott5', 'mrcaott7ott8', 'ott6', 'ott7', 'ott8', '']
    parent = [-1, 0, 1, 2, 3, 3, 1, 6, 7, 6, 1]
    rank = {1: 'no rank', 2: 'family', 3: 'genus', 4: 'species', 5: 'species', 6: 'genus', 7: 'species', 8: 'species'}
    files = dict(living=dict(label=label, parent=parent), taxonomy={o: (f'name {o}', r) for o, r in rank.items()})
    monkeypatch.setattr(dates, 'load', files.get)
    assert outside_genera() == {'ott1', 'ott2', 'mrcaott7ott8'}


def test_the_tables_are_complete():
    whole, parts, trees, limits = (curated(f'{t}.csv') for t in ('date_studies_left_out', 'dates_left_out', 'dated_trees', 'date_limits'))
    assert len({r['study'] for r in whole}) == len(whole) and not {r['study'] for r in whole} & {r['study'] for r in parts + trees}
    for r in whole + parts + trees + limits + curated('single_dates.csv') + curated('study_citations.csv'):
        assert None not in r and all(x is not None for x in r.values()), r        # a comma that is not in quotes
    for r in whole + parts:
        assert len(r['reason']) > 20, r['study']
    for r in parts:
        assert r['tree'] or r['split'], r['study']
        assert r['split'] == '' or r['split'].startswith(('ott', 'mrcaott')), r['study']
        assert r['second_tree'] in ('', 'yes'), r['study']
    assert len({r['study'] for r in trees}) == len(trees) and all(r['tree'] and r['extinct'] in ('', 'yes') for r in trees)
    where = {}
    for r in limits:
        where.setdefault(r['study'], []).append(r['where'])
        assert float(r['from'] or 0) < float(r['to'] or 'inf'), r['study']
    assert all(sorted(w) in (['everywhere'], ['inside genera', 'outside genera']) for w in where.values())
    assert set(where) == {r['study'] for r in trees} | {'ot_311'}
    for r in curated('single_dates.csv'):
        assert float(r['youngest'] or r['age']) <= float(r['age']) <= float(r['oldest'] or r['age']), r['study']


def test_a_split_is_named_by_two_living_organisms():
    # 0(1(2 3(4 5)) 6(7 8)): 4 died out, 7 has no id. The split 6 has only one organism that can name it
    living = dict(parent=[-1, 0, 1, 1, 3, 3, 0, 6, 6], label=['life', 'mrcaott2ott5', 'ott2', 'ott3', 'ott4', 'ott5', 'ott6', '', 'ott8'], gone={4: 'IUCN'})
    species = {no: ('', 'species') for no in (2, 3, 4, 5, 8)}
    assert organisms(living, species) == {'mrcaott2ott5': (2, 5), 'life': (2, 8)}
    # 0(1(2(3)) 4(5 6)): 3 is the only strain of species 2, so the website shows it as 2. 5 and 6 are two strains of species 4
    living = dict(parent=[-1, 0, 1, 2, 0, 4, 4], label=['life', 'ott1', 'ott2', 'ott3', 'ott4', 'ott5', 'ott6'], gone={})
    ranks = {1: ('', 'genus'), 2: ('', 'species'), 3: ('', 'no rank - terminal'), 4: ('', 'species'), 5: ('', 'no rank - terminal'), 6: ('', 'no rank - terminal')}
    assert organisms(living, ranks) == {'ott4': (5, 6), 'life': (2, 5)}
