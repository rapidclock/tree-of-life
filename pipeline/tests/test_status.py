"""Alive or extinct: the rules of status.py on small invented lists."""
import os
import sys
import zipfile

import pandas as pd
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import status  # noqa: E402
from common import curated  # noqa: E402
from doubles import one_species  # noqa: E402
from status import Judge, red_list, without_author  # noqa: E402


def judge_of(col=None, pbdb=None, authors=None, older=None, iucn=None, hand=None, seen=(), **more):
    """col: accepted name -> living, extinct or unknown. pbdb: name -> (extant, extinct or blank; youngest age; land vertebrate?; author).
    authors: name -> (accepted name, author) for each species that got this name."""
    judge = Judge.__new__(Judge)
    judge.__dict__.update(dict(col=col or {}, older={n: {now} for n, now in (older or {}).items()}, stems={}, inner={}, parts=set(), gone=set(), authors=authors or {}), **more)
    judge.pbdb, judge.pbdb_older, judge.fossil = pbdb or {}, {}, set()
    judge.iucn, judge.hand, judge.seen, judge.former = {n: {word} for n, word in (iucn or {}).items()}, hand or {}, set(seen), {}
    judge.learn({}, {}, set())
    judge.look_up_fossils()
    return judge


def test_who_described_it():
    same = one_species
    assert same('Meigen, 1838', 'Scudder 1894') is False                    # two crane flies
    assert same('(Linnaeus, 1758)', 'Linnaeus 1758') is True
    assert same("(d'Orbigny, 1826)", 'dOrbigny 1826') is True
    assert same('Hagen, 1862', 'Hagen 1856') is None                        # one person, two years: two species, or a mistake in one of the lists
    assert same('Böttger, 1870', 'Boettger 1871') is True
    assert same('Lam.', 'Lamarck 1804') is True
    assert same('Miq.', 'Knowlton 1899') is False                           # botanists leave the year out
    assert same('Huber, 1927', 'Brues 1927') is None                        # the same year: most likely one author, written in two ways
    assert same('', 'Smith 1900') is None and same('Smith, 1900', '') is None
    assert same('(Schedl, 1947)', 'Hagedorn 1906') is False
    assert same('(Hagedorn, 1906)', 'Wood and Bright 1992') is None         # a later author often only moved it to another genus
    assert same('(Hodgson, 1836)', '(Leach, 1815)') is False                # both are in brackets, so both are the first ones: an owl and an owlfly
    assert same('L.', 'Linnaeus, 1758') is True and same('L.', 'Mill.') is False and same('(L.) Bourg.', '(L.) O.Schwarz') is True
    assert same('(Fr.) Singer', 'Fr.') is True and same('(Th.Fr.) Arnold', '(Fr.) Gillet') is False        # a son of Fries
    assert same('Hook.f.', 'Hook.fil.') is True and same('L.f.', 'F.') is False                            # "f." is a son, "F." is Fabricius
    assert same('Mc Vaugh', 'McVaugh') is True


def test_a_fossil_under_an_older_name_of_a_living_species():
    """The fossil database has the red gurnard as Aspitrigla cuculus."""
    authors = {'Aspitrigla cuculus': [('Chelidonichthys cuculus', '(Linnaeus, 1758)')], 'Tipula picta': [('Tipula nova', 'Meigen, 1838')],
               'Conus dubius': [('Conus unus', 'Smith, 1900'), ('Conus alter', 'Smith, 1900')], 'Conus unus': [('Conus unus', 'Smith, 1901')]}
    pbdb = {'Aspitrigla cuculus': ('extinct', 3.6, False, '(Linnaeus 1758)'), 'Tipula picta': ('extinct', 23.0, False, 'Scudder 1894'),
            'Conus dubius': ('extinct', 2.6, False, 'Smith 1900'), 'Conus unus': ('extinct', 2.6, False, 'Smith 1901')}
    judge = judge_of({'Chelidonichthys cuculus': 'unknown', 'Tipula nova': 'living', 'Conus unus': 'living', 'Conus alter': 'living'}, pbdb, authors)
    assert judge.newer('Aspitrigla cuculus') == 'Chelidonichthys cuculus'
    assert judge.newer('Tipula picta') is None                              # other people named another crane fly
    assert judge.newer('Conus dubius') is None                              # one of two species, nobody knows which
    assert judge.newer('Conus unus') is None                                # its accepted name
    assert judge('Chelidonichthys cuculus')[0] == 'living'                  # the database does not know that its fossils belong to a living fish
    judge.hand['Aspitrigla cuculus'] = 'extinct'
    assert judge.newer('Aspitrigla cuculus') is None                        # a study has shown that the fossil is a species of its own


def test_what_the_fossil_database_says_under_older_names():
    names = {'Aus novus': ('Bus novus', 33.9), 'Aus recens': ('Bus recens', 2.6), 'Aus vivus': ('Bus vivus', 33.9)}
    authors = {old: [(now, 'Smith, 1900')] for now, (old, _) in names.items()}
    pbdb = {old: ('extinct', age, False, 'Smith 1900') for old, age in names.values()}
    judge = judge_of({'Aus novus': 'unknown', 'Aus recens': 'unknown', 'Aus vivus': 'living'}, pbdb, authors)
    assert judge('Aus novus') == ('extinct', 'Paleobiology Database')       # gone for 34 million years
    assert judge('Aus novus', has_dna=True)[0] == 'living'
    assert judge('Aus recens')[0] == 'living'
    assert judge('Aus vivus')[0] == 'living'                                # the Catalogue says so
    pbdb['Cus novus'] = ('extant', None, False, 'Smith 1900')
    authors['Cus novus'] = [('Aus novus', 'Smith, 1900')]
    assert judge_of({'Aus novus': 'unknown'}, pbdb, authors).record('Aus novus') == ('extant', None, False)


def test_two_organisms_of_one_name():
    """The rimu of New Zealand, Dacrydium cupressinum, and fossil pollen that someone named so in 1960."""
    age = {'Dacrydium cupressinum': 23.0, 'Conus recens': 2.6, 'Conus vivus': 23.0, 'Vespa nigra': 23.0, 'Tipula gone': 33.9, 'Aus same': 23.0, 'Conus hand': 23.0}
    pbdb = {name: ('extant' if name == 'Conus vivus' else 'extinct', last, False, 'Statz 1936') for name, last in age.items()}
    authors = {name: [(name, 'Linnaeus, 1758')] for name in age}
    authors['Vespa nigra'].append(('Vespa nigra', 'Statz, 1936'))           # the Catalogue has both
    authors['Tipula gone'].append(('Tipula gone', 'Statz, 1936'))           # both of them extinct
    authors['Aus same'] = [('Aus same', 'Statz, 1936')]
    judge = judge_of({**dict.fromkeys(age, 'unknown'), 'Tipula gone': 'extinct'}, pbdb, authors, hand={'Conus hand': 'living', 'Fenestella media': 'both'})
    assert [name for name in age if judge.namesake(name)] == ['Dacrydium cupressinum', 'Vespa nigra']
    assert judge.namesake('Fenestella media') and judge('Fenestella media') == ('living', 'checked by hand')
    assert judge('Dacrydium cupressinum')[0] == judge('Vespa nigra')[0] == 'living'
    assert judge('Conus recens')[0] == judge('Aus same')[0] == 'extinct'


def test_seen_alive():
    pbdb = {'Crucibulum spinosum': ('extinct', 33.9, False, 'Sowerby 1824')}
    assert judge_of({'Crucibulum spinosum': 'unknown'}, pbdb)('Crucibulum spinosum') == ('extinct', 'Paleobiology Database')
    assert judge_of({'Crucibulum spinosum': 'unknown'}, pbdb, seen=['Crucibulum spinosum'])('Crucibulum spinosum') == ('living', 'seen alive')


def test_what_the_red_list_says():
    judge = judge_of({'Traversia lyalli': 'living', 'Pseudophilautus maia': 'unknown', 'Gallotia simonyi': 'living'}, {'Traversia lyalli': ('extant', 0.0, True, 'Rothschild 1894'),
                     'Gallotia goliath': ('extinct', 0.0, True, 'Mertens 1942')}, older={'Philautus maia': 'Pseudophilautus maia', 'Gallotia goliath': 'Gallotia simonyi'},
                     iucn={'Traversia lyalli': 'extinct', 'Pseudophilautus maia': 'extinct', 'Gallotia simonyi': 'living'}, seen=['Traversia lyalli'])
    assert judge('Traversia lyalli') == ('extinct', 'IUCN')                 # also if the fossil database counts it as living
    assert judge('Philautus maia') == ('extinct', 'IUCN')                   # under the accepted name
    assert judge('Gallotia goliath')[0] == 'extinct'                        # the fossil database knows it as a species of its own


def test_reading_the_red_list(tmp_path, monkeypatch):
    def line(i, full, kingdom, genus, second, state, accepted):
        return '\t'.join([i, full, kingdom, '', '', '', '', genus, second, '', 'species', '', state, accepted, '', ''])
    with zipfile.ZipFile(tmp_path / 'iucn.zip', 'w') as z:
        z.writestr('taxon.txt', '\n'.join([
            line('1', 'Pseudophilautus maia Meegaskumbura, 2007', 'ANIMALIA', 'Pseudophilautus', 'maia', 'accepted', '1'),
            line('1_1', 'Philautus maia Meegaskumbura, 2007', 'ANIMALIA', '', '', 'synonym', '1'),
            line('2', 'Euphrasia mendoncae Samp.', 'PLANTAE', 'Euphrasia', 'mendoncae', 'accepted', '2'),
            line('2_1', 'Euphrasia minima Schleich.', 'PLANTAE', '', '', 'synonym', '2'),
            line('3', 'Oeceoclades seychellarum (Rolfe) Garay', 'PLANTAE', 'Oeceoclades', 'seychellarum', 'accepted', '3'),
            line('3_1', 'Eulophia seychellarum Rolfe', 'PLANTAE', '', '', 'synonym', '3'),
            line('4', 'Chelonoidis porteri (Rothschild, 1903)', 'ANIMALIA', 'Chelonoidis', 'porteri', 'accepted', '4'),
            line('4_1', 'Chelonoidis nigra ssp. nigrita (Duméril & Bibron, 1835)', 'ANIMALIA', '', '', 'synonym', '4'),
            line('5', 'Leptoxis foremanii (Lea, 1843)', 'ANIMALIA', 'Leptoxis', 'foremanii', 'accepted', '5'),
            line('6', 'Dromaius minor Spencer, 1906', 'ANIMALIA', 'Dromaius', 'minor', 'accepted', '6')]) + '\n')
        state = {'1': 'Extinct', '2': 'Extinct', '3': 'Extinct', '4': 'Extinct in the Wild', '5': 'Extinct', '6': 'Extinct'}
        z.writestr('distribution.txt', ''.join(f'{i}\t\tGlobal\t\t\t{x}\tPresent\n' for i, x in state.items()) + '1\tLK\tSri Lanka\t\t\tLeast Concern\tPresent\n')
    (tmp_path / 'wikidata').mkdir()
    status_of = lambda q: f'http://www.wikidata.org/entity/{q}'
    (tmp_path / 'wikidata' / 'iucn.csv').write_text('name,ott,st\n' + ''.join(f'{n},,{status_of(q)}\n' for n, q in (
        ('Pseudophilautus maia', 'Q211005'), ('Cynops wolterstorffi', 'Q237350'), ('Aus bus', 'Q0'))), encoding='utf8')
    monkeypatch.setattr(status, 'raw', lambda *parts: str(tmp_path.joinpath(*parts)))
    current = {'Leptoxis foremanii': ['Leptoxis foremani'], 'Dromaius minor': ['Dromaius novaehollandiae']}         # older name or spelling -> accepted name
    said = red_list({'Euphrasia minima': 'unknown', 'Eulophia seychellarum': 'unknown', 'Pseudophilautus maia': 'unknown'}, lambda name: current.get(name, ()))
    assert said == {'Pseudophilautus maia': {'extinct'}, 'Philautus maia': {'extinct'}, 'Euphrasia mendoncae': {'extinct'},           # Euphrasia minima is a species of its own
                    'Oeceoclades seychellarum': {'extinct'}, 'Eulophia seychellarum': {'extinct'}, 'Chelonoidis porteri': {'living'},     # some live in zoos
                    'Chelonoidis nigra nigrita': {'living'}, 'Cynops wolterstorffi': {'extinct'}, 'Leptoxis foremanii': {'extinct'}, 'Leptoxis foremani': {'extinct'},
                    'Dromaius minor': {'extinct'}}                          # the emu is alive, although the Catalogue counts a small extinct one as a part of it


def test_extinct_species_that_the_fossil_database_marks_as_living(monkeypatch):
    taxa = pd.DataFrame([(1, 1, 'Aeolodon', 'Aeolodon', 'genus', 'extant'), (2, 2, 'Crocodilus priscus', 'Aeolodon priscus', 'species', 'extant'),
                         (3, 2, 'Aeolodon priscus', 'Aeolodon priscus', 'species', 'extant'), (4, 4, 'Crocodylus niloticus', 'Crocodylus niloticus', 'species', 'extant'),
                         (5, 5, 'Steneosaurus edwardsi', 'Steneosaurus edwardsi', 'species', None)],
                        columns=['taxon_no', 'accepted_no', 'taxon_name', 'accepted_name', 'accepted_rank', 'is_extant']).assign(difference=None, lastapp_min_ma=145., taxon_attr='')
    taxa['class'] = 'Reptilia'
    table = [dict(number='2', name='Aeolodon priscus')]
    monkeypatch.setattr(status, 'curated', lambda file: table)
    assert list(status.right_marks(taxa).is_extant.fillna('')) == ['extant', 'extinct', 'extinct', 'extant', '']           # its older name too, but not the genus
    flag = {name: v[0] for name, v in status.pbdb_species(taxa)[0].items()}
    assert flag == {'Crocodilus priscus': 'extinct', 'Aeolodon priscus': 'extinct', 'Crocodylus niloticus': 'extant', 'Steneosaurus edwardsi': 'blank'}
    table[0]['number'] = '4'                                                # the number of another species
    with pytest.raises(SystemExit, match='4 is not Aeolodon priscus, but Crocodylus niloticus'):
        status.right_marks(taxa)


def test_the_table_of_wrong_marks():
    rows, lists = curated('marked_living.csv'), ('Catalogue of Life', 'World Register of Marine Species', 'Interim Register of Marine and Nonmarine Genera')
    assert len({r['number'] for r in rows}) == len(rows)
    assert {r['shown_by'] for r in rows} == {*lists, 'first find', 'publication', 'GBIF'}
    assert [r for r in rows if not r['source'] and r['shown_by'] != 'Catalogue of Life'] == []
    for r in rows:
        if r['shown_by'] == 'first find':
            old, young = map(float, r['source'].split('-'))
            assert old > young > 2.6, r                                     # before the ice ages
    decided = {r['name'] for file in ('alive_or_extinct.csv', 'seen_alive.csv') for r in curated(file)}
    assert {status.plain(r['name']) for r in rows} & decided == set()       # these two tables come first


@pytest.mark.parametrize('name, short', [
    ('Dasycercus byrnei (Spencer, 1896)', 'Dasycercus byrnei'), ('Albigarrdia boeckleriana  (Schweinf.) K.Lye ssp. transiens  (K.Schum.) K.Lye', 'Albigarrdia boeckleriana transiens'),
    ('Scirpus hispidulus Vahl', 'Scirpus hispidulus'), ('Conus textilis von Martens, 1880', 'Conus textilis'), ('Panthera leo persica (Meyer, 1826)', 'Panthera leo persica'),
    ('Bettongia lesueuri (Quoy & Gaimard, 1824) [orth. error]', 'Bettongia lesueuri'), ('Citrus × aurantium L.', 'Citrus aurantium')])
def test_a_name_without_its_author(name, short):
    assert without_author(name) == short
