"""Small rules of the step that takes what is not a living species off Open Tree's tree."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import living  # noqa: E402
from common import curated  # noqa: E402
from living import NOT_AN_ORGANISM, empty_group  # noqa: E402


def test_empty_sections_go_but_species_without_a_name_stay():
    for name in ('Xerula subgen. Ixoflammula', 'Trichoderma sect. Pachybasium', 'Acremonium ser. Murorum', 'Crinipellis subsect. Insignes'):
        assert empty_group(name, 'no rank - terminal')
    for name in ('Halobacteriaceae gen. sp. H1', 'Ptyssalgidae gen. n. sp. AD1153', 'Nasutitermitinae gen. N sp. MG-V', 'Bauhinia sect. Amaria Pennington 768'):
        assert not empty_group(name, 'species')
    assert not empty_group('Hemisphaeriinae gen. LZ-2010', 'genus')


def test_samples_of_soil_and_water_are_not_organisms():
    for name in ('uncultured bacterium', 'freshwater metagenome', 'synthetic Escherichia coli C321.deltaA', 'mitochondria'):
        assert NOT_AN_ORGANISM.search(name)
    for name in ('Mitochondria', 'Halobacteriaceae gen. sp. H1', 'Vector'):
        assert not NOT_AN_ORGANISM.search(name)


def test_a_fossil_from_a_museum_has_the_number_and_the_name_of_the_table(monkeypatch):
    monkeypatch.setattr(living, 'curated', lambda name: [dict(id='7', name='Nucula nokonis', why='5 fossils, Cretaceous'), dict(id='8', name='Phyllites amissus', why=''), dict(id='9', name='Phyllites kraussii', why='')])
    tax = {7: ('Nucula nokonis', 'species', False, False, 1), 8: ('Bellis perennis', 'species', True, False, 2)}              # 8 is something else by now, 9 is gone
    assert living.fossils_in_museums(tax) == {7}


def test_no_fossil_from_a_museum_is_known_to_be_alive():
    rows = curated('fossil_types.csv')
    names = {r['name'] for r in rows}
    assert len(names) == len({r['id'] for r in rows}) == len(rows) and all(r['why'] for r in rows)
    assert not names & {r['name'] for table in ('seen_alive.csv', 'alive_or_extinct.csv') for r in curated(table)}
