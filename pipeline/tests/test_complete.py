"""Species that Open Tree knows but leaves out of its tree, on a small invented tree."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import complete  # noqa: E402
from common import ott  # noqa: E402

TAX = {1: ('Nuculidae', 'family', False, False, 0), 2: ('Nucula', 'genus', False, False, 1), 3: ('Nucula nucleus', 'species', False, False, 2),
       4: ('Nucula nokonis', 'species', False, False, 2), 5: ('Nucula nitidosa', 'species', False, False, 2)}


class Judge:
    """A list calls both species living."""
    col = {'Nucula nokonis': 'living', 'Nucula nitidosa': 'living'}

    def __init__(self, species):
        pass

    def __call__(self, name, dna):
        return 'living', ''


def test_a_fossil_from_a_museum_does_not_come_back(monkeypatch, tmp_path):
    living = dict(parent=[-1, 0, 1], label=['ott1', 'ott2', 'ott3'], same={}, also={}, gone={}, unsure={})
    states = dict(open_tree=living, open_tree_split={}, taxonomy={o: TAX[o] for o in (1, 2, 3)})
    for file in ('taxonomy.tsv', 'pbdb_taxa.csv'):
        (tmp_path / file).write_text('header\n')
    monkeypatch.setattr(complete, 'load', states.get)
    monkeypatch.setattr(complete, 'save', states.__setitem__)
    monkeypatch.setattr(complete, 'raw', lambda *path: str(tmp_path / path[-1]))
    monkeypatch.setattr(complete, 'read_taxonomy', lambda same: TAX)
    monkeypatch.setattr(complete, 'curated', lambda name: [dict(id='4', name='Nucula nokonis', why='5 fossils, Cretaceous')])
    monkeypatch.setattr(complete.status, 'pbdb_species', lambda taxa: {})
    monkeypatch.setattr(complete.status, 'Judge', Judge)
    complete.main()
    names = {TAX[ott(x)][0] for x in states['completed']['label'] if ott(x)}
    assert names == {'Nuculidae', 'Nucula', 'Nucula nucleus', 'Nucula nitidosa'}
