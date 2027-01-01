"""Small rules of the step that takes what is not a living species off Open Tree's tree."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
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
