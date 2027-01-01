"""Which published dates are used, on small invented tables."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dates  # noqa: E402
from common import curated  # noqa: E402
from dates import DOUBTFUL, SECOND_TREE, USED, WHOLE_STUDY, doubtful, judge, outside_genera, study_ages  # noqa: E402

LEFT_OUT = [dict(dict.fromkeys(('tree', 'split', 'stays_from', 'second_tree'), ''), **r) for r in (
    dict(study='young', stays_from='20'),
    dict(study='two', tree='tree2', second_tree='yes'),
    dict(study='single', tree='tree1', split='ott5'))]


def tables(monkeypatch):
    monkeypatch.setattr(dates, 'curated', lambda name: [dict(study='all')] if 'studies' in name else LEFT_OUT)
    monkeypatch.setattr(dates, 'study_year', lambda s: (2000, s))


def test_what_happens_to_a_date(monkeypatch):
    tables(monkeypatch)
    say = judge(wide={'family'})
    assert say('family', 'all@tree1', 50) == WHOLE_STUDY
    # a study whose young dates are wrong: old ones stay, but not inside genera
    assert [say('family', 'young@tree1', age) for age in (19.9, 20, 300)] == [DOUBTFUL, USED, USED]
    assert say('genus', 'young@tree1', 300) == DOUBTFUL
    # one of two trees, and one single date
    assert [say('family', f'two@{t}', 9) for t in ('tree1', 'tree2')] == [USED, SECOND_TREE]
    assert [say(*x, 9) for x in (('ott5', 'single@tree1'), ('ott6', 'single@tree1'), ('ott5', 'single@tree2'))] == [DOUBTFUL, USED, USED]


def test_the_date_of_a_study(monkeypatch):
    tables(monkeypatch)
    rows = {'family': [('two@tree1', 40.), ('two@tree2', 80.), ('young@tree1', 5.), ('all@tree1', 7.), ('good@tree1', 30.), ('good@tree2', 34.), ('copy@tree1', 40.)],
            'genus': [('young@tree1', 90.)]}
    # the middle of a study's own trees. "two" repeats the age of "copy", so it counts once
    assert study_ages(rows, judge(wide={'family'})) == {'family': {'copy': 40., 'good': 32.}}


def test_doubtful_dates_are_passed_on_unless_a_good_study_says_the_same(monkeypatch):
    tables(monkeypatch)
    rows = {'a': [('young@tree1', 5.), ('good@tree1', 9.)], 'b': [('young@tree1', 5.), ('good@tree1', 5.02)],
            'c': [('two@tree2', 5.)], 'd': [('all@tree1', 5.)], 'e': [('young@tree1', 5.), ('two@tree2', 5.)]}
    assert list(doubtful(rows, judge(wide=set()))) == [('a', 5.), ('e', 5.)]


def test_splits_outside_genera(monkeypatch):
    # life > family > (genus > (split > (species, species)), split > (genus with one branch > species, species))
    label = ['ott1', 'ott2', 'ott3', 'mrcaott4ott5', 'ott4', 'ott5', 'mrcaott7ott8', 'ott6', 'ott7', 'ott8', '']
    parent = [-1, 0, 1, 2, 3, 3, 1, 6, 7, 6, 1]
    rank = {1: 'no rank', 2: 'family', 3: 'genus', 4: 'species', 5: 'species', 6: 'genus', 7: 'species', 8: 'species'}
    files = dict(living=dict(label=label, parent=parent), taxonomy={o: (f'name {o}', r) for o, r in rank.items()})
    monkeypatch.setattr(dates, 'load', files.get)
    assert outside_genera() == {'ott1', 'ott2', 'mrcaott7ott8'}


def test_the_tables_are_complete():
    whole, parts = curated('date_studies_left_out.csv'), curated('dates_left_out.csv')
    assert len({r['study'] for r in whole}) == len(whole) and not {r['study'] for r in whole} & {r['study'] for r in parts}
    for r in whole + parts:
        assert None not in r and all(x is not None for x in r.values()), r['study']        # a comma that is not in quotes
        assert len(r['reason']) > 20, r['study']
    for r in parts:
        assert r['tree'] or r['split'] or r['stays_from'], r['study']
        assert r['split'] == '' or r['split'].startswith(('ott', 'mrcaott')), r['study']
        assert r['second_tree'] in ('', 'yes') and (r['stays_from'] == '' or float(r['stays_from']) > 0), r['study']
