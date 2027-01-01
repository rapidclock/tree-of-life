"""How the dates of several studies are stored, see part 9 in DATA.md."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from write import told  # noqa: E402

NUMBER = dict(a=0, b=1, c=2)


def test_what_the_studies_say():
    # one study: its date is the one that the map draws, so it is there only once
    assert told(75.19, {'b': 75.19}, {}, NUMBER) == (751900, 1, 4)
    # two: the older one first. The map draws the middle of them, so both have their own
    assert told(80., {'a': 70., 'b': 90.}, {}, NUMBER) == (800000, 2, 5, 900000, 1, 700000)
    # three, and two of them with a range. The one in the middle is drawn
    assert told(80., {'a': 70., 'b': 90., 'c': 80.}, {'b': (85., 99.), 'c': (75., 81.)}, NUMBER) == (
        800000, 3, 6, 900000, 850000, 990000, 11, 750000, 810000, 1, 700000)
    # none fits, so the map draws no moment
    assert told(None, {'a': 70.}, {}, NUMBER) == (0, 1, 1, 700000)
    # something very young never becomes "no moment"
    assert told(.00001, {'a': .00001}, {}, NUMBER) == (1, 1, 0)
