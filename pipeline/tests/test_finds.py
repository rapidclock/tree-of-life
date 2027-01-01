"""Mistakes of the Paleobiology Database in single finds, sites and units of time. On a small invented list, and on the real tables."""
import os
import re
import sys

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import finds  # noqa: E402
from common import curated  # noqa: E402
from fossils import core, ends, time_range  # noqa: E402

FINDS = pd.DataFrame([(1, 10, 100, 'Campanian', None, 83.6, 72.2), (2, 10, 101, 'Campanian', None, 83.6, 72.2), (3, 11, 100, 'Elton', None, 422.7, 421.3),
                      (4, 12, 100, 'Elton', 'Whitcliffe', 422.7, 419.6), (5, 13, 102, 'Sheinwoodian', 'Elton', 432.9, 421.3), (6, 14, 103, 'Lutetian', None, None, None)],
                     columns=['occurrence_no', 'collection_no', 'reference_no', 'early_interval', 'late_interval', 'max_ma', 'min_ma'])
ELTON = dict(unit='Elton', older='426.7', younger='425.0')


def site(sites, older='', younger='', study=''):
    return dict(sites=sites, study=study, name='Here', older=older, younger=younger)


def ages(left_out=(), sites=(), units=()):
    t = finds.correct(FINDS, left_out, sites, units)
    return {n: (a, b) for n, a, b in zip(t.occurrence_no, t.max_ma, t.min_ma)}, list(t.occurrence_no[t.wrong]), list(t.occurrence_no[t.changed])


def test_nothing_changes_without_a_correction():
    _, wrong, changed = ages()
    assert wrong == changed == []


def test_a_unit_of_time_gets_its_right_numbers():
    now, wrong, changed = ages(units=[ELTON])
    assert now[3] == (426.7, 425.)              # only this unit
    assert now[4] == (426.7, 419.6)             # from this unit to another one
    assert now[5] == (432.9, 425.)              # from another unit to this one
    assert now[1] == (83.6, 72.2)
    assert wrong == [] and changed == [3, 4, 5]


def test_a_site_gets_its_right_age():
    now, wrong, changed = ages(sites=[site('10 12', '66.0', '56.0')], units=[ELTON])
    assert now[1] == now[2] == now[4] == (66., 56.)     # the age of a site is more exact than that of a unit
    assert now[3] == (426.7, 425.)
    assert wrong == [] and changed == [1, 2, 3, 4, 5]


def test_only_the_finds_of_one_study():
    now, _, changed = ages(sites=[site('10', '66.0', '56.0', study='101')])
    assert now[1] == (83.6, 72.2) and now[2] == (66., 56.) and changed == [2]


def test_finds_that_do_not_count():
    assert ages(sites=[site('10', study='100')])[1:] == ([1], [1])                      # a site whose right age nobody knows
    assert ages(left_out=[dict(finds='3 5'), dict(finds='1')])[1:] == ([1, 3, 5], [1, 3, 5])


def test_a_number_that_is_not_there_stops_the_build():
    for wrong in (dict(units=[dict(ELTON, unit='Eltonn')]), dict(sites=[site('99')]), dict(sites=[site('10', study='103')]), dict(left_out=[dict(finds='1 77')])):
        with pytest.raises(SystemExit):
            ages(**wrong)


def test_the_list_of_finds(monkeypatch, tmp_path):
    path = tmp_path / 'pbdb_occs.csv'
    FINDS.assign(accepted_no=7, primary_reso='').to_csv(path, index=False)
    tables = {'finds_left_out.csv': [dict(finds='1')], 'site_ages.csv': [], 'time_units.csv': [ELTON]}
    monkeypatch.setattr(finds, 'raw', lambda name: path)
    monkeypatch.setattr(finds, 'curated', tables.get)
    right = finds.read_finds('accepted_no', 'max_ma')
    assert list(right) == ['accepted_no', 'max_ma', 'changed'] and len(right) == 5 and right.max_ma.max() == 432.9
    every = finds.read_finds('occurrence_no', wrong=True)
    assert list(every.occurrence_no[every.wrong]) == [1] and len(every) == 6


def test_a_rough_age_changes_nothing_if_there_is_a_better_one():
    # So a site may get a wide age where nothing more exact is known.
    exact = [(393.5, 388., False), (375.2, 372.2, False)]
    assert time_range(exact)[:4] == time_range(exact + [(443.1, 358.9, False)])[:4] == (393.5, 388., 375.2, 372.2)
    assert ends(core({r[:2]: 1 for r in exact})) == (393.5, 388., 375.2, 372.2)
    assert time_range([(443.1, 358.9, False)])[:4] == (443.1, 358.9, 443.1, 358.9)


def test_finds_that_are_far_apart_are_in_doubt():
    def doubt(*ages):
        return time_range([(a, b, False) for a, b in ages])[5]
    assert not doubt((100.5, 93.9)) and not doubt((100.5, 93.9), (72.2, 66.), (66., 61.7))
    assert doubt((143.1, 132.6), (100.5, 93.9))                     # 32 million years
    assert not doubt((143.1, 132.6), (110., 100.5), (100.5, 93.9))
    assert not doubt((1000., 720.), (635., 538.8))                  # before the Cambrian, finds are rare
    assert doubt((1000., 720.), (477.1, 468.))
    assert time_range([(143.1, 132.6, False), (100.5, 93.9, False)])[:4] == (143.1, 132.6, 100.5, 93.9)      # the ages stay as they are


def test_the_tables():
    left_out, sites, units = (curated(f'{t}.csv') for t in ('finds_left_out', 'site_ages', 'time_units'))
    for r in left_out + sites + units:
        assert len(r['why']) > 20 and len(r['source']) > 5 and None not in r and None not in r.values(), r
    for r in sites + units:
        assert bool(r['older']) == bool(r['younger']), r
        assert not r['older'] or 541 > float(r['older']) > float(r['younger']) > 0, r
    assert all(r['older'] for r in units) and len({r['unit'] for r in units}) == len(units)
    numbers = [n for r in left_out for n in r['finds'].split()]
    assert len(set(numbers)) == len(numbers) and all(n.isdigit() for n in numbers)
    assert len({r['species'] for r in left_out}) == len(left_out)
    places = [n for r in sites for n in r['sites'].split()]
    assert len(set(places)) == len(places) and all(n.isdigit() for n in places + [r['study'] for r in sites if r['study']])
    for r in left_out:                  # the age that a reason names is written from old to young
        if m := re.search(r'that is (\d+) to (\d+) million', r['why']):
            assert int(m[1]) > int(m[2]), r
