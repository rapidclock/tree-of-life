"""Groups that have only fossils on the tree: do their members live elsewhere on it?"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from apart import around, own, same_group, same_organism  # noqa: E402
from common import curated  # noqa: E402
from match import Groups  # noqa: E402


def groups(*lines):
    """Groups of the fossil database. Each line goes from small to large: name, rank, and for the smallest one if it is extinct or extant."""
    g = Groups.__new__(Groups)
    g.g, t = {}, 0
    for line in lines:
        for k, (name, rank, *mark) in enumerate(line):
            t += 1
            g.g[t] = [name, rank, t + 1 if k + 1 < len(line) else 0, *(mark or ['extant']), '']
    return g


def test_the_same_name_is_not_enough():
    g = groups([('Parkinsonia', 'genus'), ('Parkinsoniidae', 'family'), ('Ammonoidea', 'subclass'), ('Cephalopoda', 'class'), ('Mollusca', 'phylum'), ('Animalia', 'kingdom')],
               [('Domiporta', 'genus'), ('Murchisoniidae', 'family'), ('Mollusca', 'phylum'), ('Animalia', 'kingdom')])
    assert not same_group(g, 1, 'genus', ['Fabaceae', 'Fabales', 'Magnoliopsida', 'Plantae'])          # an ammonite, and a tree
    assert not same_group(g, 7, 'genus', ['Mitridae', 'Gastropoda', 'Mollusca', 'Animalia'])            # in animals, one phylum is not enough
    assert not same_group(g, 1, 'family', ['Cephalopoda', 'Mollusca', 'Animalia'])                      # a genus is no family


def test_the_same_group_in_both_lists():
    g = groups([('Rutaceae', 'family'), ('Sapindales', 'order'), ('Angiospermae', 'subphylum'), ('Plantae', 'kingdom')],
               [('Cyclammina', 'genus'), ('Lituolidae', 'family'), ('Foraminifera', 'phylum'), ('Chromista', 'kingdom')])
    assert same_group(g, 1, 'family', ['Sapindales', 'Magnoliopsida', 'Plantae'])
    assert same_group(g, 5, 'genus', ['Cyclamminidae', 'Loftusiida', 'Foraminifera', 'Chromista'])      # the lists rarely agree on more for one-celled organisms


def test_a_genus_that_the_database_calls_extinct_needs_the_same_family():
    coral = [('Scleractinia', 'order'), ('Anthozoa', 'class'), ('Cnidaria', 'phylum'), ('Animalia', 'kingdom')]
    g = groups([('Isastrea', 'genus', 'extinct'), ('Montlivaltiidae', 'family'), *coral], [('Dipturus', 'genus', 'extinct'), ('Rajidae', 'family'), ('Animalia', 'kingdom')])
    assert not same_group(g, 1, 'genus', ['Merulinidae', 'Scleractinia', 'Anthozoa', 'Cnidaria', 'Animalia'])
    assert same_group(g, 7, 'genus', ['Rajidae', 'Rajiformes', 'Animalia'])


def test_the_same_species_in_both_lists():
    plant, coral = ['Ludwigia', 'Onagraceae', 'Myrtales', 'Archaeplastida', 'Eukaryota'], ['Calophyllum', 'Polycoeliidae', 'Rugosa', 'Cnidaria', 'Animalia']
    assert not same_organism(['Ludwigia', 'Graphoceratidae', 'Ammonoidea', 'Mollusca', 'Animalia'], plant, 'Ludwigia alternifolia')
    assert not same_organism(coral, ['Calophyllum', 'Calophyllaceae', 'Archaeplastida'], 'Calophyllum inophyllum')
    assert not same_organism(['Cyathus', 'Aparchitidae', 'Ostracoda', 'Animalia'], ['Cyathus', 'Nidulariaceae', 'Fungi'], 'Cyathus striatus')
    assert not same_organism(['Bufo', 'Mollusca', 'Animalia'], ['Bufo', 'Bufonidae', 'Chordata', 'Metazoa'], 'Bufo bufo')
    assert same_organism(['Bufo', 'Chordata', 'Animalia'], ['Bufo', 'Bufonidae', 'Chordata', 'Metazoa'], 'Bufo bufo')
    assert same_organism(['Mnium', 'Plantae', 'Eukaryota'], ['Mnium', 'Mniaceae', 'Archaeplastida', 'Eukaryota'], 'Mnium hornum')
    assert same_organism(['Chaetoceros', 'Chaetocerotaceae', 'Chromista'], ['Chaetoceros', 'Mediophyceae', 'SAR'], 'Chaetoceros affinis')


def test_small_things():
    assert own('Globularia (Globularia)') == 'Globularia' == own('Globularia')
    assert around({1: 2, 2: 3}, 1) == [1, 2] and len(around({1: 2, 2: 1}, 1)) == 150         # a circle comes to an end
    assert {r['alive'] for r in curated('living_groups.csv')} == {'yes', 'no'}
