"""The rule that tells between which ages a study is used, on invented dates."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from date_limits import bands, ends, work_out  # noqa: E402


def dates(age, others, n):
    return [(age, others)] * n


def test_bands_hold_at_least_ten_dates():
    # 12 dates below 1 million years, 4 and 7 in the next two bands, 20 from 10 to 20, and 3 older ones that join them
    pairs = dates(.5, 5, 12) + dates(1.5, 1, 4) + dates(3, 2, 7) + dates(15, 20, 15) + dates(15, 40, 5) + dates(80, 80, 3)
    assert bands(pairs) == [(0, 1, 12, 0), (1, 5, 11, 11), (5, math.inf, 23, 18)]
    assert bands(dates(3, 3, 2)) == [(0, math.inf, 2, 2)] and bands([]) == []


def test_only_the_young_and_the_old_end_are_cut():
    inf = math.inf
    assert ends([(0, 5, 20, 9), (5, 20, 20, 10), (20, 50, 30, 2), (50, 100, 10, 8), (100, inf, 12, 5)]) == (5, 100)       # what lies between stays
    assert ends([(0, 5, 20, 19), (5, inf, 20, 10)]) == (0, inf)
    assert ends([(0, 5, 20, 1), (5, inf, 20, 9)]) == (0, 0)


def test_a_study_with_wrong_young_dates_no_longer_counts_against_another():
    # "bad" has ages ten times too young below 10 million years. "new" agrees with the good study, but at the young splits only "bad" can be compared with it
    good = {f'o{i}': 50. + i / 9 for i in range(20)} | {f'm{i}': 8. + i / 9 for i in range(15)}
    bad = {f'o{i}': 51. + i / 9 for i in range(20)} | {f'm{i}': .8 + i / 90 for i in range(15)} | {f'y{i}': .4 for i in range(12)}
    new = {f'o{i}': 52. + i / 9 for i in range(20)} | {f'm{i}': 7. + i / 9 for i in range(15)} | {f'y{i}': 4. for i in range(12)}
    limits, _ = work_out(dict(good=good, bad=bad, new=new), ['bad', 'new'], set(good) | set(bad), {})
    assert limits['bad', True] == limits['bad', False] == (1, math.inf)           # its next date is 51
    assert limits['new', True] == (0, math.inf)
