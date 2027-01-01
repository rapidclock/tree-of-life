"""What the Catalogue of Life and other lists say about names: read from small invented lists."""
import collections
import os
import sys
import types
import zipfile

import pyarrow as pa
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lists  # noqa: E402
import status  # noqa: E402
from common import AUTHOR  # noqa: E402
from lists import Catalogue, authors_of, beyond, described, extended, ncbi_entries  # noqa: E402
from status import Judge, accepted_twice, catalogue_of_life, record  # noqa: E402

WORMS, FUNGORUM = 'https://www.marinespecies.org/aphia.php?p=taxdetails&id=', 'http://www.indexfungorum.org/names/NamesRecord.asp?RecordID='
# id, id of what it belongs to, name, rank, status, extinct, code, link, author
SMALL_LIST = f'''G1, , Argentina, genus, accepted, , botanical,
G2, G1, Oldgenus, genus, synonym, , botanical,
G3, G1, Doubtful, genus, ambiguous synonym, , botanical,
A, G1, Argentina anserina, species, accepted, false, botanical,
A1, A, Argentina anserina subsp. anserina, subspecies, accepted, , botanical,
A2, A, Argentina anserina subsp. groenlandica, subspecies, accepted, , botanical,
A3, A1, Potentilla anserina, species, synonym, , botanical,
A4, A2, Potentilla egedii, species, synonym, , botanical,
A5, A, Potentilla dubia, species, ambiguous synonym, , botanical,
A6, A2, Argentina anserina var. anserina, variety, accepted, , botanical,
A7, A6, Potentilla minor, species, synonym, , botanical,
A8, A1, Argentina anserina var. rara, variety, accepted, , botanical,
A9, A8, Potentilla rara, species, synonym, , botanical,
C, , Carabus (Morphocarabus) gemmifer, species, accepted, , zoological,
C1, C, Carabus gemmifer mesites, subspecies, accepted, , zoological,
C2, C1, Carabus oldus, species, synonym, , zoological,
C3, C, Carabus gemmifer gemmifer, subspecies, accepted, , zoological,
D, , Conus textile, species, accepted, false, zoological, {WORMS}215451
D1, D, Cylinder textile, species, synonym, , zoological, {WORMS}428401
D2, D, Conus textile, species, synonym, , zoological,
D3, D, Amanita muscaria, species, synonym, , zoological,
D4, Z, Conus lost, species, synonym, , zoological,
E, , Amanita muscaria, species, accepted, , botanical, {FUNGORUM}161061
E1, E, Agaricus muscarius, species, synonym, , botanical, {FUNGORUM}121461
E2, E, Agaricus dubius, species, misapplied, , botanical, {FUNGORUM}7
F, , Twin name, species, accepted, true, zoological,
F2, , Twin name, species, accepted, false, zoological,
H, , Dodo dodo, species, accepted, true, zoological,
I1, X, Lost parent minor, subspecies, accepted, false, zoological,
J, , Draba × incerta, species, accepted, , botanical,
J1, J, Draba × mixta, species, synonym, , botanical,
J2, , Draba incerta, species, accepted, true, botanical,
K, , Citrus × aurantium, species, accepted, false, botanical,
K1, K, Citrus (Papeda) × vulgaris, species, synonym, , botanical,
L, , Canis familiaris, species, accepted, false, zoological,
L1, L, Canis lupus familiaris, subspecies, synonym, , zoological,
L2, L, Canis familiaris minor, subspecies, synonym, , zoological,
L3, L, Carabus gemmifer gemmifer, subspecies, synonym, , zoological,
L4, L, Canis twice minor, subspecies, synonym, , zoological,
L5, D, Canis twice minor, subspecies, synonym, , zoological,
L6, L, Ulmus changii var. minor, variety, synonym, , botanical,
M, , Prunus amygdalus, species, accepted, false, botanical, , Batsch
M1, M, Prunus dulcis, species, ambiguous synonym, , botanical, , (Mill.) D.A.Webb
M2, A, Prunus dulcis, species, ambiguous synonym, , botanical, , Rouchy
M3, A, Potentilla anserina, species, ambiguous synonym, , botanical, , Bab.
N, , Trilobita, class, accepted, true, zoological,
N1, , Twingenus, genus, accepted, true, zoological,
N2, , Twingenus, genus, accepted, false, zoological,'''
COLUMNS = ['ID', 'parentID', 'scientificName', 'rank', 'status', 'extinct', 'code', 'link', 'authorship', 'basionymID']


def archive(tmp_path, monkeypatch, name, text, columns=COLUMNS, **fixed):
    """Writes a list as an archive of the Catalogue, and lets the code read it."""
    more = ['sourceID', 'notho', 'nameStatus', 'family', 'order', 'taxGroup']
    with zipfile.ZipFile(tmp_path / name, 'w') as z:
        rows = ['\t'.join('col:' + c for c in columns + more)]
        for line in text.splitlines():
            c = [x.strip().replace(';', ',') for x in line.split(',')]
            c += [''] * (len(columns) - len(c))
            rows.append('\t'.join(c[:len(columns)] + [fixed.get(m, '') for m in more]))
        z.writestr('NameUsage.tsv', '\n'.join(rows) + '\n')
    for module in (lists, status):
        monkeypatch.setattr(module, 'raw', lambda *parts: str(tmp_path.joinpath(*parts)))
    monkeypatch.setattr(status, 'WORK', str(tmp_path / 'none'))
    monkeypatch.setattr(status, 'save', lambda *x: None)


@pytest.fixture
def col(tmp_path, monkeypatch):
    archive(tmp_path, monkeypatch, 'col.zip', SMALL_LIST)
    (tmp_path / 'pbdb_taxa.csv').write_text('taxon_name\nPrunus dulcis\nPrunus amygdalus\nConus (Cylinder) textile\nPrunus\n')
    return catalogue_of_life()


def test_an_older_name_of_a_subspecies_stands_for_its_species(col):
    assert col['older'] == {**dict.fromkeys(('Potentilla anserina', 'Potentilla egedii', 'Potentilla minor', 'Potentilla rara'), {'Argentina anserina'}), 'Carabus oldus': {'Carabus gemmifer'},
                            'Cylinder textile': {'Conus textile'}, 'Agaricus muscarius': {'Amanita muscaria'}, 'Citrus vulgaris': {'Citrus aurantium'}}
    assert col['parts'] == {'Potentilla egedii', 'Potentilla minor', 'Potentilla rara', 'Carabus oldus'}           # names of a part of the species only
    assert col['inner'] == {'Carabus mesites': 'Carabus gemmifer'}          # two animals of one genus cannot share the third word, two plants can


def test_alive_or_extinct_in_the_catalogue(col):
    assert col['col'] == {'Argentina anserina': 'living', 'Carabus gemmifer': 'unknown', 'Conus textile': 'living', 'Amanita muscaria': 'unknown',
                          'Twin name': 'unknown', 'Dodo dodo': 'extinct', 'Lost parent': 'living', 'Draba incerta': 'extinct', 'Citrus aurantium': 'living',
                          'Canis familiaris': 'living', 'Prunus amygdalus': 'living'}
    assert col['gone'] == {'Trilobita'}         # not if a living genus has the same name
    assert col['crosses'] == {'Citrus aurantium': 'Citrus × aurantium'}             # Draba × incerta is not the species Draba incerta


def test_names_that_are_not_clear(col):
    assert col['unclear'] == {'Potentilla dubia': {('Argentina anserina', '')}, 'Prunus dulcis': {('Prunus amygdalus', '(Mill.) D.A.Webb'), ('Argentina anserina', 'Rouchy')}}
    assert col['older']['Potentilla anserina'] == {'Argentina anserina'}            # it has a sure meaning as well


def test_who_gave_the_names_that_the_fossil_database_has(col):
    """Each species with such a name, also those that have it as an older or doubtful one."""
    assert col['authors'] == {'Prunus dulcis': [('Prunus amygdalus', '(Mill.) D.A.Webb'), ('Argentina anserina', 'Rouchy')], 'Prunus amygdalus': [('Prunus amygdalus', 'Batsch')],
                              'Conus textile': [('Conus textile', ''), ('Conus textile', '')]}


def test_who_gave_a_name(col):
    """Of accepted species and of older names. Names without an author are left out."""
    assert authors_of({'Prunus dulcis', 'Prunus amygdalus', 'Conus textile', 'Panthera leo'}) == {'Prunus dulcis': ['(Mill.) D.A.Webb', 'Rouchy'], 'Prunus amygdalus': ['Batsch']}


def test_a_species_as_a_part_of_another_one(col):
    """Only if the Catalogue has it once, and not as an accepted part or as a part of the species itself."""
    assert col['lower'] == {'Canis lupus familiaris': 'Canis familiaris', 'Ulmus changii minor': 'Canis familiaris'}


def test_record_numbers(col):
    assert col['numbers'] == {'worms:215451': ('Conus textile', False), 'worms:428401': ('Conus textile', False),
                              'if:161061': ('Amanita muscaria', False), 'if:121461': ('Amanita muscaria', False)}
    assert col['groups'] == {'Argentina': 'Argentina', 'Oldgenus': 'Argentina', 'Trilobita': 'Trilobita', 'Twingenus': 'Twingenus'}
    assert col['fungi'] == {'Amanita muscaria', 'Agaricus muscarius', 'Agaricus dubius'}
    assert record('aphia.php?p=taxdetails&amp;id=12') == 'worms:12' and record('https://example.org/12') == ''


def judge_of(col, listed=None, more=None, gone=()):
    judge = Judge.__new__(Judge)
    judge.__dict__.update(col)
    judge.hand, judge.iucn, judge.pbdb, judge.pbdb_older, judge.fossil, judge.seen, judge.former = {}, {}, {}, {}, set(), set(), {}
    judge.learn(listed or {}, more or {}, set(gone))
    return judge


def test_the_judge_finds_accepted_names(col):
    judge = judge_of(col, {'Only There': 'extinct'}, {'Conus oldest': {'Conus textile'}, 'Aus bus': {'Only There'}})
    assert judge.knows('Conus textile') and judge.knows('Only There') and not judge.knows('Cylinder textile')
    assert set(judge.current('Potentilla egedii')) == {'Argentina anserina'} and judge.current('Argentina anserina') == ()
    assert judge.current('Argentina anserinus') == ('Argentina anserina',)          # another Latin ending
    assert judge.current('Carabus mesites') == ('Carabus gemmifer',) and judge.only_part('Carabus mesites')
    assert set(judge.current('Conus oldest')) == {'Conus textile'} and judge.current('Conus unknown') == ()
    assert judge.only_part('Potentilla egedii') and not judge.only_part('Potentilla anserina')
    assert judge('Aus bus') == ('extinct', 'Catalogue of Life') and judge('Conus oldest')[0] == 'living'


def test_what_the_extended_release_calls_extinct(col):
    judge = judge_of(col, gone=['Oldfamily'])
    assert judge('Oldfamily') == ('extinct', 'Catalogue of Life') == judge('Trilobita')
    assert judge('Oldfamily', has_dna=True)[0] == 'living'
    judge.pbdb['Oldfamily'] = 'extant', None, False, ''
    assert judge('Oldfamily')[0] == 'living'


def test_other_names_of_the_catalogue(tmp_path, monkeypatch, col):
    cat = Catalogue()
    cat.details(['A', 'C', 'D'])
    assert cat.older == {'A': ['Potentilla anserina'], 'D': ['Cylinder textile', 'Conus textile', 'Amanita muscaria']}
    assert cat.within == {'A': ['Potentilla egedii', 'Potentilla minor', 'Potentilla rara'], 'C': ['Carabus oldus', 'Carabus mesites']}
    assert cat.unclear == {'A': ['Potentilla dubia', 'Prunus dulcis', 'Potentilla anserina'], 'D': ['Canis twice minor']}
    assert cat.name['C'] == 'Carabus gemmifer' and cat.groups['G1'] == ('Argentina', 'genus', '', False) and cat.about['A'].extinct == 'false'


def test_two_species_with_a_link_to_the_same_first_name():
    """The Catalogue gives a snail of Jamaica, Cyclostoma album at first, the first name of a snail of the Andes. What is settled by hand counts."""
    who, both = '(G. B. Sowerby I, 1833)', ('Colobostylus albus', 'Bostryx albus')
    species, others = {n[0]: (n, who, True, 'F') for n in both}, [('F', 'B', 'Bulinus albus', 'G. B. Sowerby I, 1833')]
    assert len(accepted_twice(species, others)) == 1
    assert accepted_twice(species, others, {both}) == accepted_twice(species, others, {both[::-1]}) == {}


def test_a_species_that_the_catalogue_accepts_twice(tmp_path, monkeypatch):
    """Both names go back to the same first name, by the same people. Two people, or one person in two genera, can use the same second word for two species."""
    archive(tmp_path, monkeypatch, 'col.zip', f'''P1, , Chromis pacifica, species, accepted, , zoological, {WORMS}1, Allen & Erdmann; 2020,
P2, , Pycnochromis pacifica, species, accepted, , zoological, , (Allen & Erdmann; 2020), P1
P3, P1, Chromis oldus, species, synonym, , zoological, {WORMS}3, Fowler; 1901,
P4, P1, Chromis pacifica minor, subspecies, accepted, , zoological, , Smith; 1999,
P5, P4, Chromis minor, species, synonym, , zoological, , Smith; 1999,
C1, , Cerceris tricolor, species, accepted, , zoological, , F. Smith; 1856,
C2, , Podagritus tricolor, species, accepted, , zoological, , (F. Smith; 1856),
C3, C2, Crabro tricolor, species, synonym, , zoological, , F. Smith; 1856,
H1, , Conchoecia obtusata, species, provisionally accepted, true, zoological, , G. O. Sars; 1866,
H2, , Obtusoecia obtusata, species, accepted, , zoological, , (Sars; 1866),
H3, H2, Conchoecia obtusata, species, ambiguous synonym, , zoological, , G. O. Sars; 1866,
B1, , Platybelone platyura, species, accepted, , zoological, , (Bennett; 1832), B3
B2, , Platybelone platura, species, accepted, , zoological, , (Ruppell; 1837), B3
B3, B2, Belone platura, species, synonym, , zoological, , Ruppell; 1837,
T1, , Alcyonium cydonium, species, accepted, false, zoological, , Linnaeus; 1767,
T2, , Geodia cydonium, species, accepted, true, zoological, , (Linnaeus; 1767), T1
S1, , Hexatoma eos, species, provisionally accepted, false, zoological, , Alexander; 1949,
S2, , Hexatoma eos, species, accepted, , zoological, , Alexander; 1949,
N1, , Notoscopelus kroyeri, species, accepted, , zoological, , (Malm; 1861) Later; 1950, N3
N2, , Lampanyctus kroyeri, species, accepted, , zoological, , (Malm; 1861) Early; 1920, N3
N3, N1, Scopelus kroyeri, species, synonym, , zoological, , Malm; 1861,
U1, , Nicholsina usta, species, accepted, , zoological, , (Valenciennes; 1840),
U2, , Nicholsina ustus, species, accepted, , zoological, , ,
D1, , Deretrema combesae, species, accepted, , zoological, , Bray & Justine; 2008,
D2, , Deretrema combesorum, species, accepted, , zoological, , Bray & Justine; 2008,
L1, , Lepidocyrtus coeruleus, species, accepted, , zoological, , (Denis; 1924),
L2, , Lepidocyrtus coerulea, species, accepted, , zoological, , (Salmon; 1951),''')
    (tmp_path / 'pbdb_taxa.csv').write_text('taxon_name\nChromis pacifica\n')
    col = catalogue_of_life()
    assert col['again'] == {'P1': 'P2', 'H1': 'H2', 'T1': 'T2', 'S1': 'S2', 'N2': 'N1', 'U2': 'U1'}
    alone = ('Nicholsina usta', 'Deretrema combesae', 'Deretrema combesorum', 'Lepidocyrtus coeruleus', 'Lepidocyrtus coerulea')           # named after one person and after several
    assert col['col'] == {**dict.fromkeys(alone, 'unknown'), 'Pycnochromis pacifica': 'unknown', 'Cerceris tricolor': 'unknown', 'Podagritus tricolor': 'unknown', 'Obtusoecia obtusata': 'extinct', 'Platybelone platyura': 'unknown',
                          'Platybelone platura': 'unknown', 'Geodia cydonium': 'extinct', 'Hexatoma eos': 'living', 'Notoscopelus kroyeri': 'unknown'}
    # What the entry that does not count says about the species belongs to the other one.
    assert {n: some for n, some in col['older'].items() if 'pacifica' in str(some)} == {n: {'Pycnochromis pacifica'} for n in ('Chromis pacifica', 'Chromis oldus', 'Chromis minor')}
    assert col['numbers'] == {'worms:1': ('Pycnochromis pacifica', False), 'worms:3': ('Pycnochromis pacifica', False)} and col['inner'] == {'Chromis minor': 'Pycnochromis pacifica'}
    assert col['authors'] == {'Chromis pacifica': [('Pycnochromis pacifica', 'Allen & Erdmann, 2020')]}
    cat = Catalogue(col['again'])
    cat.details(cat.name)
    assert set(cat.name) == {'P2', 'C1', 'C2', 'H2', 'B1', 'B2', 'T2', 'S2', 'N1', 'U1', 'D1', 'D2', 'L1', 'L2'} and cat.accepted == set(col['col'])
    assert cat.older['P2'] == ['Chromis pacifica', 'Chromis oldus'] and cat.within['P2'] == ['Chromis minor'] and cat.twin == {'P2': ['Chromis pacifica'], 'H2': ['Conchoecia obtusata'],
                                                                                                                              'T2': ['Alcyonium cydonium'], 'N1': ['Lampanyctus kroyeri'], 'U1': ['Nicholsina ustus']}
    assert {i: x.extinct for i, x in cat.about.items() if x.extinct} == {'H2': 'true', 'T2': 'true'}


def test_the_extended_release(tmp_path, monkeypatch):
    archive(tmp_path, monkeypatch, 'col_xr.zip', '''X, , Galatella sedifolia, species, accepted, , botanical,
X1, X, Galatella sedifolia subsp. sedifolia, subspecies, accepted, , botanical,
X2, X1, Erigeron acer, species, synonym, , botanical,
Y, , Maniola jurtina, species, accepted, true, zoological,
Y1, Y, Papilio janira, species, synonym, , zoological,
Z, , Newgenus, genus, accepted, , zoological,
Z1, Z, Notnew, genus, synonym, , zoological,
Z2, , Oldgenus, genus, accepted, true, zoological,
Q1, , Bairdia fornicata, species, accepted, true, zoological,
Q2, , Bairdia fornicata, species, accepted, false, zoological,''', sourceID='2004')
    listed, older, sources, gone = extended({'Erigeron acer', 'Maniola jurtina', 'Aus bus', 'Newgenus', 'Notnew', 'Oldgenus', 'Bairdia fornicata'})
    assert listed == {'Maniola jurtina': 'extinct', 'Newgenus': 'unknown', 'Oldgenus': 'unknown', 'Bairdia fornicata': 'unknown'} and older == {'Erigeron acer': {'Galatella sedifolia'}}
    assert sources == {'Erigeron acer': {'2004'}} and gone == {'Oldgenus'}            # two ostracods are called Bairdia fornicata


def test_what_other_lists_must_agree_about(monkeypatch, col):
    """The extended release counts unless GBIF has the name under another species. What only the World Flora Online says counts if GBIF says the same."""
    older = {'Aus bus': {'Cus bus'}, 'Aus dus': {'Cus eus'}, 'Erigeron acer': {'Galatella sedifolia'}, 'Erigeron idem': {'Galatella idem'}}
    sources = collections.defaultdict(set, {'Erigeron acer': {'2004'}, 'Erigeron idem': {'2004'}})
    gbif = collections.defaultdict(set, {'Aus bus': {'Fus bus'}, 'Aus dus': {'Fus gus'}, 'Erigeron idem': {'Galatella idem'}})
    monkeypatch.setattr(lists, 'extended', lambda names: ({}, {name: set(x) for name, x in older.items()}, sources, {'Oldfamily'}))
    monkeypatch.setattr(lists, 'in_gbif', lambda names: gbif)
    asked = []
    monkeypatch.setattr(lists, 'in_ncbi', lambda names: asked.extend(names) or {'Aus nus': {'Cylinder textile'}})
    judge = judge_of(col)
    beyond({*older, 'Aus nus', 'Conus textile', 'Cylinder textile', 'Carabus gemmifer'}, judge)
    assert judge.gone == {'Trilobita', 'Oldfamily'}
    assert judge.more == {'Aus bus': {'Cus bus'}, 'Erigeron idem': {'Galatella idem'}, 'Aus nus': {'Conus textile'}}
    assert set(asked) == {'Aus nus', 'Aus dus', 'Erigeron acer'}            # NCBI is asked about what no other list knows


def test_numbers_in_wikidata(tmp_path, monkeypatch):
    """One entry has the numbers of two names. This counts only if the second word is the same, or nearly the same in one genus."""
    (tmp_path / 'items').mkdir()
    (tmp_path / 'items' / 'col.csv').write_text('i,id\nQ1,A1\nQ2,A2\nQ3,A3\nQ4,A4\nQ5,A9\n')
    (tmp_path / 'items' / 'ott.csv').write_text('i,ott\nQ1,4\nQ2,2\nQ3,3\nQ4,5\nQ5,1\nQ2,x\n')
    monkeypatch.setattr(lists, 'raw', lambda *parts: str(tmp_path.joinpath(*parts)))
    missing = {'A1': 'Maghrebotrogus altifrons', 'A2': 'Conus geographus', 'A3': 'Conus textile', 'A4': 'Patella geographus'}
    tax = {1: ('Amphimallon altifrons',), 2: ('Conus geogrphus',), 3: ('Conus marmoreus',), 4: ('Amphimallon altifrons minor',), 5: ('Nacella geogrphus',)}
    links = collections.defaultdict(dict)
    lists.wikidata_links(missing, {name for name, in tax.values()}, types.SimpleNamespace(name=missing), tax, {4: 1}, links)
    assert links == {'A1': {'Amphimallon altifrons': 'Wikidata'}, 'A2': {'Conus geogrphus': 'Wikidata'}}


def test_names_that_no_list_has_an_author_for(monkeypatch):
    table = lambda names, *rows: pa.table(list(map(pa.array, zip(*rows))), names=names)
    col = table(['ID', 'parentID', 'scientificName', 'rank', 'status', 'family', 'superfamily', 'order'],
                ('1', None, 'Bradybaena radicicola', 'species', 'accepted', 'Camaenidae', None, 'Stylommatophora'),
                ('2', None, 'Lygephila alikanga', 'species', 'accepted', 'Erebidae', 'Noctuoidea', 'Lepidoptera'),
                ('3', None, 'Conus marmoreus', 'species', 'accepted', 'Conidae', None, 'Neogastropoda'),
                ('4', None, 'Patella rara', 'species', 'accepted', 'Patellidae', None, 'Patellogastropoda'),
                ('5', '4', 'Conus rarus', 'species', 'synonym', None, None, None))                      # so the tree has Patella rara
    listed = table(['scientificName', 'authorship'], ('Bradybaena radicicolla', 'Benson'), ('Bradybaena radicidola', None))
    backbone = table(['canonical_name', 'authorship', 'bracket_authorship'], ('Asticta alikanga', None, None))
    tax = {1: ('Camaenidae', 'family', 0, 0, 0), 2: ('Bradybaena radicidola', 'species', 0, 0, 1), 3: ('Bradybaena radicicolla', 'species', 0, 0, 1), 4: ('Noctuoidea', 'superfamily', 0, 0, 0),
           5: ('Asticta alikanga', 'species', 0, 0, 4), 6: ('Conus marmoreus', 'species', 0, 0, 0), 7: ('Conus rarus', 'species', 0, 0, 0), 8: ('Patellidae', 'family', 0, 0, 0),
           9: ('Nacella rara', 'species', 0, 0, 8), 10: ('Asticta minor', 'species', 0, 0, 4)}
    monkeypatch.setattr(lists, 'usages', lambda archive, want: {'col.zip': col, 'col_xr.zip': listed}[archive])
    monkeypatch.setattr(lists, 'gbif', lambda columns: backbone)
    monkeypatch.setattr(lists, 'read_taxonomy', lambda: tax)
    monkeypatch.setattr(lists, 'numbers_elsewhere', lambda ids: {o: [f'gbif:{o}0', f'if:{o}1', 'if:x'] for o in ids})
    assert lists.without_author(set(tax)) == {'gbif': {20, 50}, 'if': {21, 51}}
    assert lists.without_author(set(tax) - {2}) == {'gbif': {50}, 'if': {51}}


def test_records_that_were_asked_for_one_by_one(tmp_path, monkeypatch):
    (tmp_path / 'gbif_records.csv').write_text('record,name,author\n1,Aus bus,"(Smith, 1900)"\n2,Aus cus,\n')
    (tmp_path / 'index_fungorum.csv').write_text('record,name,author,year,first,current\n3,Lichen lichen,(L.) Fr.,1801,,Lichen novus\n')
    monkeypatch.setattr(lists, 'raw', lambda *parts: str(tmp_path.joinpath(*parts)))
    assert list(lists.old_records()) == [('Aus bus', '(Smith, 1900)'), ('Lichen lichen', '(L.) Fr., 1801')]


def test_names_with_their_authors():
    assert described('Panthera leo (Linnaeus, 1758)') == ('Panthera leo', '(Linnaeus, 1758)')
    assert described('"Felis leo" Linnaeus, 1758') == ('Felis leo', 'Linnaeus, 1758')
    for name in ('Panthera leo persica (Meyer, 1826)', 'Panthera leo', 'Aus bus f. minor Smith', 'Aus bus pv. minor Smith'):
        assert described(name) is None


def test_entries_of_strains_and_subspecies(tmp_path, monkeypatch):
    (tmp_path / 'ncbi').mkdir()
    (tmp_path / 'ncbi' / 'nodes.dmp').write_text(''.join(f'{i}\t|\t{up}\t|\t{rank}\t|\tx\t|\n' for i, up, rank in
                                                         [('1', '1', 'genus'), ('2', '1', 'species'), ('3', '2', 'subspecies'), ('4', '3', 'strain'), ('5', '1', 'no rank')]))
    monkeypatch.setattr(lists, 'raw', lambda *parts: str(tmp_path.joinpath(*parts)))
    whole = ncbi_entries()
    assert [whole(x) for x in ('2', '3', '4', '5', '1')] == ['2', '2', '2', '5', '1']


def test_the_author_is_not_a_part_of_the_name():
    clean = lambda name: AUTHOR.sub(r'\1', name)
    assert clean('Iris orientalis Mill., 1768') == 'Iris orientalis' and clean('Asterina gibbosa (Pennant, 1777)') == 'Asterina gibbosa'
    for name in ('Contracaecum rudolphii A Bullini et al., 1986', 'Panthera leo', 'Aus bus Smith non Jones, 1901', 'Bacillus bacterium X 1999', 'Influenza virus 1977'):
        assert clean(name) == name
