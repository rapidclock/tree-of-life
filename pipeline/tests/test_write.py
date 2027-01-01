"""How the dates of several studies are stored, see part 9 in DATA.md."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import write  # noqa: E402
from write import Labels, told  # noqa: E402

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


def test_two_organisms_with_one_name_keep_their_own_former_names(monkeypatch):
    """Solenopsis bicolor is an ant and a plant. Former names are kept by the scientific name."""
    tax = {1: ('Solenopsis bicolor', 'species', True, False, 0), 2: ('Solenopsis bicolor', 'species', True, False, 0)}
    there = dict(taxonomy=tax, fossils={}, names=dict(alias={}), living=dict(also={'Solenopsis bicolor': ['Carebarella bicolor', 'Laurentia bicolor']}, same={}), graft=dict(renamed={}))
    monkeypatch.setattr(write, 'load', there.get)
    monkeypatch.setattr(write, 'curated', lambda table: [dict(id='2', not_its_name='Carebarella bicolor; Another name')] if table == 'former_names_of_another.csv' else [])
    names = Labels()
    assert names.aliases(('ott', 1)) == ['Carebarella bicolor', 'Laurentia bicolor'] and names.aliases(('ott', 2)) == ['Laurentia bicolor']
