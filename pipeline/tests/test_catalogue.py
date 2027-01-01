"""Which species of the Catalogue of Life are new to the tree, and where they hang: on small invented lists."""
import collections
import os
import sys

import pyarrow as pa

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import catalogue  # noqa: E402
from catalogue import Groups, Kin, OnTree, find_missing, hang_new, sort_out  # noqa: E402
from common import catalogue_number  # noqa: E402
from doubles import MAYBE, OTHER, SAME, sound, stem, verdict  # noqa: E402
from hang import BROAD_GROUP, SPLIT_GROUP, Hang  # noqa: E402
from lists import Catalogue, Species, families  # noqa: E402
from status import plain  # noqa: E402

# The tree: a fig tree, and sea snails of two families. Ids are 1, 2, 3 ...
HERE = '''life, no rank
Metazoa, kingdom, life
Gastropoda, class, Metazoa
Neogastropoda, order, Gastropoda
Ficidae, family, Gastropoda
Ficus, genus, Ficidae
Ficus gracilis, species, Ficus
Ficus variegata, species, Ficus
Conidae, family, Neogastropoda
Conus, genus, Conidae
Conus marmoreus, species, Conus
Conus textile, species, Conus
Archaeplastida, kingdom, life
Magnoliopsida, class, Archaeplastida
Moraceae, family, Magnoliopsida
FICUS, genus, Moraceae
Ficus carica, species, FICUS
Ficus elastica, species, FICUS'''
# The Catalogue of Life: id, name, rank, group around it. A # before the name: extinct.
LIST = '''N, Animalia, kingdom
G, Gastropoda, class, N
NG, Neogastropoda, order, G
FD, Ficidae, family, G
FC, Ficus, genus, FD
FC2, Ficus gracilis, species, FC
FC3, Ficus variegata, species, FC
FC4, Ficus ficus, species, FC
CD, Conidae, family, NG
CN, Conus, genus, CD
CN2, Conus marmoreus, species, CN
CN3, Conus textile, species, CN
CN4, Conus geographus, species, CN
CN5, #Conus fossilis, species, CN
P, Plantae, kingdom
MG, Magnoliopsida, class, P
MR, Moraceae, family, MG
FP, Ficus, genus, MR
FP2, Ficus carica, species, FP
FP3, Ficus elastica, species, FP
FP4, Ficus benghalensis, species, FP
FP5, Ficus gracilis, species, FP'''


def split(text):
    return [[x.strip() for x in line.split(',')] + [''] for line in text.splitlines()]


def lists(more_here='', more_listed='', older=None, within=None, unclear=None):
    """Returns (catalogue, tree, taxonomy by id, id by name) for the two lists above with some more rows."""
    here, listed = split(HERE + more_here), split(LIST + more_listed)
    at = {name: i + 1 for i, (name, *_) in enumerate(here)}
    tax = {at[name]: ('Ficus' if name == 'FICUS' else name, rank, False, False, at.get(up, 0)) for name, rank, up, *_ in here}
    living = dict(parent=[at.get(up, 0) - 1 for _, _, up, *_ in here], label=[f'ott{at[name]}' for name, *_ in here], unsure={}, also={}, gone={})
    cat = Catalogue.__new__(Catalogue)
    clean = lambda name: name.lstrip('#')
    cat.groups = {i: (clean(name), rank, up, name[0] == '#') for i, name, rank, up, *_ in listed if rank != 'species'}
    cat.name = {i: plain(clean(name)) for i, name, rank, *_ in listed if rank == 'species'}
    cat.up = {i: up for i, name, rank, up, *_ in listed if rank == 'species'}
    cat.accepted, cat.about, cat.fossil_lists = set(cat.name.values()), {}, set()
    cat.names = cat.accepted
    cat.older, cat.within, cat.unclear = (collections.defaultdict(list, x or {}) for x in (older, within, unclear))

    def family(i):
        return next((cat.groups[a][0] for a in cat.above(i) if cat.groups[a][1] == 'family'), '')
    cat.about = {i: Species(clean(name), 'Author, 1900', up, 'accepted', '', '', 'true' if name[0] == '#' else '', '', '1', family(i), '') for i, name, rank, up, *_ in listed if rank == 'species'}
    cat.details = lambda some: None
    return cat, living, tax, at


def tools(cat, living, tax, split_groups=None, homes=None, another=()):
    kin = Kin(cat, tax)
    tree = OnTree(living, tax, tax, dict(species={}, groups={}))
    hang = Hang(living, dict(tax), split_groups or {}, tax)
    return kin, tree, hang, Groups(cat, kin, hang, tree, list(another), set(), homes or {})


class NoGroupDiedOut:
    def match(self, *_):
        return False


def line(hang, v):
    out = []
    while hang.parent[v] >= 0:
        v = hang.parent[v]
        o = catalogue.ott(hang.label[v])
        out.append(hang.ranked[o][0] if o else '')
    return out


def put(new, more_here='', more_listed='', **more):
    """Hangs some new species. Returns name -> names of what is around it, and the hang."""
    cat, living, tax, at = lists(more_here, more_listed)
    kin, tree, hang, groups = tools(cat, living, tax, **more)
    report = hang_new(new, {}, cat, groups, hang, living, NoGroupDiedOut())
    return {i: line(hang, hang.here[catalogue_number(i)]) for i in new if catalogue_number(i) in hang.here}, hang, report


def test_what_is_missing(monkeypatch):
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    cat, living, tax, at = lists(older={'CN4': ['Conus textile']})
    kin, tree, hang, groups = tools(cat, living, tax)
    missing, another = find_missing(cat, tree, kin, living)
    # not the extinct one. A fig has the same name as a snail that is on the tree, so the fig is missing.
    assert missing == {'FC4': 'Ficus ficus', 'FP4': 'Ficus benghalensis', 'CN4': 'Conus geographus', 'FP5': 'Ficus gracilis'}
    assert another == []                                        # "Conus textile" is the name of another accepted species
    cat.accepted.remove('Conus textile')
    missing, another = find_missing(cat, tree, kin, living)
    assert 'CN4' not in missing and another == [('CN4', 'Conus textile', 'synonym')]


def test_what_died_out_lately(monkeypatch):
    """The Catalogue calls these extinct. The Red List knows that one of them died out after the year 1500 and that another one is alive."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    monkeypatch.setattr(catalogue, 'other_lists', lambda *_: ({}, {}, set(), {}))
    monkeypatch.setattr(catalogue, 'open_tree_links', lambda *_: None)
    cat, living, tax, at = lists('', '\nCX, #Nesophontes, genus, CD\nCX2, #Nesophontes edithae, species, CX\nCX3, #Nesophontes vivus, species, CX\nCX4, #Nesophontes vetus, species, CX')
    kin, tree, hang, groups = tools(cat, living, tax)
    said = {'Nesophontes edithae': ('extinct', 'IUCN'), 'Nesophontes vivus': ('living', 'IUCN')}
    judge = lambda name: said.get(name) or (('extinct', 'Catalogue of Life') if name in ('Nesophontes vetus', 'Conus fossilis') else ('living', ''))
    missing, another = find_missing(cat, tree, kin, living, lambda name: judge(name)[1] in catalogue.KNOWN)
    assert {'CX2', 'CX3', 'CN4'} <= set(missing) and not {'CX4', 'CN5'} & set(missing)
    new, another, report, known, _ = sort_out(missing, cat, tree, kin, living, tax, tax, judge)
    assert {'CX2', 'CX3', 'CN4'} <= set(new) and known == {'CX2': 'extinct', 'CX3': 'living'}

    class TheGenusDiedOut:
        def match(self, name, *_):
            return name == 'Nesophontes'
    hang_new(['CX2', 'CX3', 'CN4'], known, cat, groups, hang, living, TheGenusDiedOut())
    here = hang.here[catalogue_number('CX2')]
    assert line(hang, here)[:2] == line(hang, hang.here[catalogue_number('CX3')])[:2] == ['Nesophontes', 'Conidae']
    assert living['gone'] == {here: ('Nesophontes edithae', 'IUCN')}


def test_an_older_name_of_a_part_of_it_and_a_doubtful_one(monkeypatch):
    """Conus geographus is on the tree as Conus obesus, which the Catalogue gives to one of its subspecies. Ficus carica may be Ficus benghalensis."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    here = '\nConus obesus, species, Conus\nFicus indica, species, FICUS'
    cat, living, tax, at = lists(here, within={'CN4': ['Conus obesus']}, unclear={'FP4': ['Ficus indica']})
    kin, tree, hang, groups = tools(cat, living, tax)
    missing, another = find_missing(cat, tree, kin, living)
    assert another == [('CN4', 'Conus obesus', 'synonym')]
    assert 'CN4' not in missing and 'FP4' not in missing and 'FC4' in missing


def test_the_sign_of_a_cross_makes_no_difference(monkeypatch):
    """Many lists write a cross between two species without its sign."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    more = '\nFPX, Ficus × mixta, species, FP\nFPY, Ficus × nova, species, FP\nFPZ, Ficus × medius, species, FP'
    cat, living, tax, at = lists('\nFicus mixta, species, FICUS\nFicus x medius, species, FICUS', more)
    kin, tree, hang, groups = tools(cat, living, tax)
    assert {'Ficus mixta', 'Ficus medius'} <= set(tree.now)
    assert not {'FPX', 'FPY', 'FPZ'} & set(find_missing(cat, tree, kin, living)[0])          # two are on the tree, and a cross is never added
    assert plain('Ficus (Sycomorus) × mixta') == 'Ficus mixta' and plain('× Halimiocistus atlanticus') == 'Halimiocistus atlanticus'
    assert plain('Satyrium w-album') == 'Satyrium w-album' and plain('Danio kyathit x Danio quagga') == 'Danio kyathit x Danio quagga'


def test_a_fossil_namesake_blocks_only_its_own_kingdom(monkeypatch):
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    cat, living, tax, at = lists()
    kin, tree, hang, groups = tools(cat, living, tax)
    for kingdom, blocked in (('Metazoa', False), ('Archaeplastida', True), ('', True)):
        tree.extinct = {'Ficus benghalensis': {kingdom}}
        assert ('FP4' not in find_missing(cat, tree, kin, living)[0]) == blocked


def test_a_species_hangs_from_the_right_one_of_two_genera():
    here, hang, _ = put(['FC4', 'FP4'])
    assert here['FC4'] == ['Ficus', 'Ficidae', 'Gastropoda', 'Metazoa', 'life']
    assert here['FP4'] == ['Ficus', 'Moraceae', 'Magnoliopsida', 'Archaeplastida', 'life']
    assert hang.unsure == {hang.here[catalogue_number(i)]: BROAD_GROUP for i in ('FC4', 'FP4')}


def test_a_new_genus_hangs_from_its_family_once():
    # the Catalogue has genus Novus twice in one family. A third one is a fig relative.
    more = '\nNV, Novus, genus, CD\nNV2, Novus a, species, NV\nNV3, Novus b, species, NV\nNW, Novus, genus, CD\nNW2, Novus c, species, NW\nNX, Novus, genus, MR\nNX2, Novus a, species, NX\nNW3, Novus a, species, NW'
    here, hang, report = put(['NV2', 'NV3', 'NW2', 'NX2', 'NW3'], more_listed=more)
    assert here['NV2'] == here['NV3'] == here['NW2'] == ['Novus', 'Conidae', 'Neogastropoda', 'Gastropoda', 'Metazoa', 'life']
    assert here['NX2'] == ['Novus', 'Moraceae', 'Magnoliopsida', 'Archaeplastida', 'life']
    assert hang.count['genus'] == 2 and 'NW3' not in here
    assert [(r[0], r[3]) for r in report if r[0] == 'NW3'] == [('NW3', 'a second species with this name')]


def test_a_new_genus_hangs_beside_the_genus_that_its_family_mostly_is():
    # family Olividae is on the tree as one genus
    here, listed = '\nOlividae, family, Neogastropoda\nOliva, genus, Neogastropoda\nOliva oliva, species, Oliva\nOliva bulbosa, species, Oliva', '\nVD, Olividae, family, NG\nVX, Olivella, genus, VD\nVX2, Olivella nana, species, VX'
    cat, living, tax, at = lists(here, listed)
    tax[at['Oliva']] = tax[at['Oliva']][:4] + (at['Olividae'],)
    living['label'][at['Olividae'] - 1] = ''
    genus = at['Oliva'] - 1
    kin, tree, hang, groups = tools(cat, living, tax, {at['Olividae']: ('Olividae', 'family', genus, genus, 1., 1., 2)})
    hang_new(['VX2'], {}, cat, groups, hang, living, NoGroupDiedOut())
    v = hang.here[catalogue_number('VX2')]
    assert line(hang, v) == ['Olivella', '', 'Neogastropoda', 'Gastropoda', 'Metazoa', 'life']
    assert hang.parent[genus] == hang.parent[hang.parent[v]]            # both genera hang from the new point
    assert hang.unsure == {v: BROAD_GROUP, hang.parent[v]: SPLIT_GROUP}


def test_the_rest_of_a_genus_whose_species_are_elsewhere():
    # The tree has two cones under the name Leptoconus, which the Catalogue counts as Conus. It has no genus Cylinder, whose species are among them.
    listed = '\nCY, Cylinder, genus, CD\nCY2, Cylinder a, species, CY\nCY3, Cylinder b, species, CY'
    cat, living, tax, at = lists('\nConus a, species, Conus', listed)
    kin, tree, hang, groups = tools(cat, living, tax, another=[('CY2', 'Conus a', 'synonym')])
    hang_new(['CY3'], {}, cat, groups, hang, living, NoGroupDiedOut())
    v = hang.here[catalogue_number('CY3')]
    assert line(hang, v)[0] == 'Conidae' and hang.unsure == {v: SPLIT_GROUP}       # beside genus Conus, not in it
    # the same if an earlier step has found that they are one species
    cat, living, tax, at = lists('\nConus a, species, Conus', listed)
    living['also'] = {'Conus a': ['Cylinder a']}
    kin, tree, hang, groups = tools(cat, living, tax)
    hang_new(['CY3'], {}, cat, groups, hang, living, NoGroupDiedOut())
    assert hang.unsure == {hang.here[catalogue_number('CY3')]: SPLIT_GROUP}


def test_one_genus_in_different_orders():
    """Open Tree has each of these genera in an order that the Catalogue does not give."""
    here = ('\nFungi, kingdom, life\nOrdo one, order, Fungi\nAlga, genus, Ordo one\nAlga a, species, Alga'
            '\nInsecta, class, Metazoa\nDiptera, order, Insecta\nMusca, genus, Diptera\nMusca a, species, Musca'
            '\nOrdo two, order, Gastropoda\nLimax, genus, Ordo two\nLimax a, species, Limax\nConus a, species, Conus')
    listed = ('\nF, Fungi, kingdom\nF2, Ordo three, order, F\nF3, Alga, genus, F2\nF4, Alga b, species, F3'
              '\nJ, Insecta, class, N\nJ2, Coleoptera, order, J\nJ3, Musca, genus, J2\nJ4, Musca b, species, J3'
              '\nG3, Limax, genus, CD\nG4, Limax b, species, G3\nG5, Conus a, species, CN')
    cat, living, tax, at = lists(here, listed)
    kin, tree, hang, groups = tools(cat, living, tax)
    assert groups.genus('F3') == at['Alga']             # only one genus of fungi can have this name
    assert groups.genus('G3') == at['Limax']            # the same class, and not insects, although it is not where the rest of family Conidae is
    assert groups.genus('J3') == 0                      # a fly and a beetle
    # unless the Catalogue has a second genus of this name that fits better
    cat.groups['Q2'], cat.groups['Q3'] = ('Ordo two', 'order', 'G', False), ('Limax', 'genus', 'Q2', False)
    kin, tree, hang, groups = tools(cat, living, tax)
    assert [groups.genus(g) for g in ('G3', 'Q3')] == [0, at['Limax']]


def test_gbif_names_a_family_where_the_catalogue_has_none():
    cat, living, tax, at = lists(more_listed='\nPP, Pupa, genus, G\nPP2, Pupa a, species, PP\nPQ, Quies, genus, G\nPQ2, Quies a, species, PQ')
    gbif = pa.table(list(map(pa.array, zip(*[
        ('1', 'CLASS', 'ACCEPTED', None, None, 'Gastropoda'), ('2', 'FAMILY', 'ACCEPTED', '1', None, 'Conidae'), ('3', 'CLASS', 'ACCEPTED', None, None, 'Insecta'), ('4', 'FAMILY', 'ACCEPTED', '3', None, 'Muscidae'),
        ('5', 'GENUS', 'ACCEPTED', '1', '2', 'Pupa'), ('6', 'GENUS', 'ACCEPTED', '3', '4', 'Quies'), ('7', 'GENUS', 'SYNONYM', '1', '2', 'Quies'), ('8', 'GENUS', 'ACCEPTED', '1', '2', 'Conus')]))),
        names=['id', 'rank', 'status', 'class', 'family', 'canonical_name'])
    homes = families(gbif, ['PP2', 'PQ2', 'CN4'], cat)
    assert homes == {'PP': 'Conidae'}                   # Quies is an insect there, and Conus has a family already
    kin, tree, hang, groups = tools(cat, living, tax, homes=homes)
    hang_new(['PP2', 'PQ2'], {}, cat, groups, hang, living, NoGroupDiedOut())
    assert [line(hang, hang.here[catalogue_number(i)])[1] for i in ('PP2', 'PQ2')] == ['Conidae', 'Gastropoda']


# ---------- is it on the tree under another name? ----------

def test_the_same_word_with_another_ending_or_spelling():
    assert stem('castanea') == stem('castaneus') == stem('castaneum') and stem('alba') != stem('nigra')
    assert sound('brasiliensis') == sound('braziliensis') and sound('iavana') == sound('javana') and sound('nigro-alare') == sound('nigroalare')


def test_who_described_it():
    assert verdict('(Linnaeus, 1758)', ['L., 1758']) == SAME                # moved to another genus since
    assert verdict('Linnaeus, 1758', ['Linnaeus, 1758']) == MAYBE           # one author can use a word twice in one year
    assert verdict('Breuning, 1938', ['Breuning, 1965']) == OTHER
    assert verdict('Hemsl.', ['Kiritshenko, 1951']) == OTHER
    assert verdict('Hemsl.', []) == MAYBE and verdict('', ['Hemsley']) == MAYBE
