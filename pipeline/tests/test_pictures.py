"""Does a picture of Wikidata show the organism of the page? A small tree with real names, and made-up entries."""
import pytest

import pictures
import points

TREE = ('o1', 'Eukaryota', 'domain', [
    ('o2', 'Metazoa', 'kingdom', [
        ('o3', 'Aves', 'class', [
            ('p4', 'Pelagornithidae', 'family', [('p5', 'Pelagornis', 'genus', [('p6', 'Pelagornis sandersi', 'species', []), ('p7', 'Pelagornis miocaenus', 'species', [])])]),
            ('o8', 'Psittacidae', 'family', [('o9', 'Ara', 'genus', [('p10', 'Ara guadeloupensis', 'species', [])]), ('o11', 'Amazona', 'genus', [('p12', 'Amazona violacea', 'species', [])])])]),
        ('o13', 'Insecta', 'class', [('o14', 'Chrysomelidae', 'family', [('o15', 'Cassida', 'genus', [('o16', 'Cassida viridis', 'species', [])]), ('o21', 'Chrysolina', 'genus', [('o22', 'Chrysolina (Fastuolina) fastuosa', 'species', [])])]),
                                  ('o23', 'Hesperiidae', 'family', [('o24', 'Perrotia', 'genus', [('o25', 'Perrotia gillias', 'species', [])])])])]),
    ('o26', 'Fungi', 'kingdom', [('o27', 'Lachnaceae', 'family', [('o28', 'Perrotia', 'genus', [('o29', 'Perrotia flammea', 'species', [])])])]),
    ('o17', 'Archaeplastida', 'kingdom', [('o18', 'Lamiaceae', 'family', [('o19', 'Mentha', 'genus', [('o20', 'Mentha aquatica', 'species', [])])])])])
ENTRIES = {1: ('Pelagornis sandersi', 'Pelagornis', 'Pelagornithidae', 'Aves'), 2: ('Pelagornis miocaenus', 'Pelagornis', 'Pelagornithidae', 'Aves'), 3: ('Pelagornis', 'Pelagornithidae', 'Aves'),
           4: ('Amazona violacea', 'Amazona', 'Psittacidae', 'Aves'), 5: ('Mentha aquatica', 'Mentha', 'Lamiaceae', 'Chloroplastida'), 6: ('Psittacus violaceus', 'Psittacus', 'Psittacidae', 'Aves'), 7: ('Cassida viridis', 'Cassida', 'Chrysomelidae', 'Insecta'),
           8: ('Neornithes', 'Aves'), 9: ('Pelagornis mauretanicus', 'Pelagornis', 'Pelagornithidae', 'Aves'), 10: ('Mentha × aquatica', 'Mentha', 'Lamiaceae', 'Chloroplastida'), 11: ('Pelagornis sandersii', 'Pelagornis', 'Pelagornithidae', 'Aves'),
           12: ('Cassida', 'Chrysomelidae', 'Insecta', 'Metazoa'), 13: ('Cassida nebulosa', 'Cassida', 'Chrysomelidae', 'Insecta'), 14: ('Chrysomelidae', 'Insecta')}


HAND = (('*', 'Pelagornis, old drawing.jpg', 'no'), ('Ara guadeloupensis', 'Parrots of Guadeloupe.jpg', 'yes'), ('Mentha aquatica', 'Water mint.jpg', 'no'), ('Amazona violacea', 'Water mint.jpg', 'yes'),
        ('Pelagornis miocaenus', 'Beak in Paris.jpg', 'yes'), ('Pelagornis miocaenus', 'Skull in Paris.jpg', 'yes'), ('Pelagornis sandersi', 'Skull in Lima.jpg', 'no'),
        ('Cassida viridis', 'Beetle in Rome.jpg', 'no'), ('o24', 'Wings in Paris.jpg', 'yes'), ('o24', 'Spots in Paris.jpg', 'no'),
        ('Pelagornis miocaenus', 'Drawing of Pelagornis.jpg', 'genus'))


class Items:
    """Entries of Wikidata: number -> name, then the groups around it. shows: file -> entries that are in the picture."""
    def __init__(self, shows={}, files={}):
        self.names, self.groups = {i: (e[0],) for i, e in ENTRIES.items()}, ENTRIES
        self.called = {e[0]: (i,) for i, e in ENTRIES.items()}
        self.shows, self.pictures = shows, files

    def around(self, i):
        return frozenset(self.groups[i][1:])


@pytest.fixture
def look(tmp_path, monkeypatch):
    lines = []

    def add(point, up):
        i, name, rank, inside = point
        line = [len(lines), up, 0, 0, rank, 1, 0, int(not inside), 0, i, name, '', '', '', '', 0, '']
        lines.append(line)
        for x in inside:
            add(x, line[0])
        line[15] = len(lines) - line[0]
    add(TREE, -1)
    (tmp_path / 'points.tsv').write_text(''.join('\t'.join(map(str, x)) + '\n' for x in lines))
    monkeypatch.setattr(points, 'WORK', str(tmp_path))
    monkeypatch.setattr(pictures, 'older_names', lambda names: {'Pelagornis mauretanicus': [('Pelagornis miocaenus', '', True)]})
    monkeypatch.setattr(pictures, 'curated', lambda name: [{'organism': organism, 'file': file, 'right': right} for organism, file, right in HAND])
    tree = points.Points()

    def sure(file, i, shows=(), older=()):
        p = tree.id.index(i)
        return pictures.Pictures(Items({file: shows}), tree).sure(file, p, [tree.name[p], *older])
    sure.tree = tree
    return sure


def test_the_name_of_the_file_tells_which_species_it_is(look):
    assert look('Pelagornis miocaenus.jpg', 'p7') == 2
    assert look('Pelagornis miocaenus.jpg', 'p6') == 0              # the picture at the entry of Pelagornis sandersi
    assert look('Skull in Charleston.jpg', 'p6') == look('Pelagornis.jpg', 'p6') == 1
    assert look('Pelagornis miocaenus.jpg', 'p5') == look('Pelagornis miocaenus.jpg', 'p4') == 2         # its genus and its family
    assert look('Amazona.violacea.jpg', 'o9') == 0                  # a picture at the entry of the macaws, Ara
    assert look('Black pepper.jpg', 'p6') == 1                      # not every pair of words is the name of a species
    assert look('Chrysolina fastuosa.jpg', 'o22') == 2 and look('Cassida viridis.jpg', 'o22') == 0       # a name with a subgenus in the middle


def test_wikimedia_commons_tells_what_a_picture_shows(look):
    assert look('IMG 1.jpg', 'p6', (1,)) == 2
    assert look('IMG 1.jpg', 'p6', (2,)) == 0
    assert look('IMG 1.jpg', 'p6', (1, 2)) == 2                     # both are in the picture
    assert look('IMG 1.jpg', 'p6', (3,)) == look('IMG 1.jpg', 'p6', (8,)) == 1     # the genus, and a group that is not on the tree: this does not say which member
    assert look('IMG 1.jpg', 'p4', (2,)) == 2
    assert look('IMG 1.jpg', 'p4', (4,)) == 0


def test_if_the_name_of_the_file_and_commons_differ_one_of_them_is_wrong(look):
    assert look('Pelagornis sandersi.jpg', 'p6', (2,)) == 0
    assert look('Pelagornis sandersi.jpg', 'p6', (3,)) == 2         # only its genus
    assert look('Cassida viridis on mint.jpg', 'o16', (5,)) == 2    # no near relative: it is only in the picture as well


def test_an_insect_on_a_plant(look):
    """Commons can name only the plant. The plates of the British Entomology show the insect as well."""
    assert look('Britishentomologyvolume8Plate138.jpg', 'o16', (5,)) == 1
    assert look('Mentha aquatica.jpg', 'o16', (5,)) == look('Mentha aquatica.jpg', 'o16') == 0
    assert look('IMG 1.jpg', 'p6', (7,)) == 0                       # an insect at the entry of a bird


def test_a_butterfly_and_a_fungus_with_the_same_name(look):
    assert look('Perrotia flammea.jpg', 'o24') == look('Perrotia flammea.jpg', 'o25') == 0          # the picture at the entry of the butterflies
    assert look('Perrotia flammea.jpg', 'o28') == look('Perrotia gillias.jpg', 'o24') == 2
    assert look('Perrotia.jpg', 'o24') == 2                         # nothing says that it is not
    assert look('Spot 5 on Perrotia flammea.jpg', 'o16') == 1       # another name altogether can be what the beetle sits on


def test_other_names_of_the_same_species(look):
    assert look('Psittacus violaceus.jpg', 'p12', (6,)) == 2        # the same second word in another genus
    assert look('Psittacus violaceus.jpg', 'p12', older=['Psittacus violaceus']) == 2
    assert look('IMG 1.jpg', 'p7', (9,)) == 2                       # an older name in the Catalogue of Life
    assert look('IMG 1.jpg', 'p6', (9,)) == 0
    assert look('IMG 1.jpg', 'o20', (10,)) == 2                     # with the sign of a cross
    assert look('Psittacus guadeloupensis.jpg', 'p10') == look('Macaw (Psittacus ara guadeloupensis).jpg', 'p10') == 2
    assert look('Amazona violacea guadeloupensis.jpg', 'p10', (4,)) == 2       # once a part of the species that Commons names
    assert look('Amazona violacea.jpg', 'p10', (4,)) == 0


def test_what_was_decided_by_hand_counts_first(look):
    assert look('Parrots_of_Guadeloupe.jpg', 'p10', (4,)) == 2
    assert look('Water_mint.jpg', 'o20', (5,)) == 0
    assert look('Pelagornis,_old_drawing.jpg', 'p5') == look('Pelagornis,_old_drawing.jpg', 'p6', (1,)) == 0         # for every organism


def test_a_row_can_have_the_id_of_one_of_two_organisms_with_the_same_name(look):
    assert look('Wings in Paris.jpg', 'o24') == 2 and look('Wings in Paris.jpg', 'o28') == 1
    assert look('Spots in Paris.jpg', 'o24') == 0 and look('Spots in Paris.jpg', 'o28') == 1
    shots, at = pictures.Pictures(Items(), look.tree), look.tree.id.index
    assert shots.picked(at('o24'), ['Perrotia']) == 'Wings in Paris.jpg' and shots.picked(at('o28'), ['Perrotia']) is None


def test_a_drawing_that_can_show_any_species_of_the_genus_stays(look):
    """facts.py writes a remark for it."""
    shots, p = pictures.Pictures(Items({}, {1: ('Drawing of Pelagornis.jpg',)}), look.tree), look.tree.id.index('p7')
    assert look('Drawing of Pelagornis.jpg', 'p7', (1,)) == 1
    assert shots.told('Drawing_of_Pelagornis.jpg', p, ['Pelagornis miocaenus']) == 'genus' and shots.best((1,), p, ['Pelagornis miocaenus']) == (None, 'Beak in Paris.jpg')


def test_a_picture_that_was_chosen_by_hand(look):
    def best(i, *entries):
        p = look.tree.id.index(i)
        return pictures.Pictures(Items({}, {1: ('Pelagornis sandersi.jpg',), 2: ('Pelagornis miocaenus.jpg',), 3: ('Skull in Lima.jpg',)}), look.tree).best(entries, p, [look.tree.name[p]])
    assert best('p7', 2) == best('p7') == (None, 'Beak in Paris.jpg')                    # the first one in the table. No entry of Wikidata has it
    assert best('p6', 1) == (1, 'Pelagornis sandersi.jpg')
    assert best('p6', 3) is None
    assert best('p5', 3) == (3, 'Skull in Lima.jpg')


def test_the_picture_of_a_group_that_has_only_this_species_here(look):
    """Cassida viridis is the only tortoise beetle of the small tree."""
    def best(around, file, *shows):
        return pictures.Pictures(Items({file: shows}, {around: (file,)}), look.tree).best((), look.tree.id.index('o16'), ['Cassida viridis'], around)
    assert best(12, 'Beetle.jpg') == (12, 'Beetle.jpg')
    assert best(12, 'Beetle.jpg', 13) == (12, 'Beetle.jpg')         # Cassida nebulosa is a species of the same genus. The page says that it can be one
    assert best(14, 'Beetle.jpg', 13) is None                       # the same picture at the entry of the family
    assert best(14, 'Beetle.jpg') == (14, 'Beetle.jpg')
    assert best(12, 'Amazona violacea.jpg') is None                 # another genus
    assert best(12, 'Beetle in Rome.jpg') is None                   # refused by hand for this species


def test_the_best_picture_of_some_entries(look):
    p, files = look.tree.id.index('p6'), {1: ('Pelagornis miocaenus.jpg', 'Plate 7.pdf', 'Skull.jpg'), 2: ('A Pelagornis sandersi.jpg', 'Wing.jpg')}
    best = lambda *entries: pictures.Pictures(Items({}, files), look.tree).best(entries, p, ['Pelagornis sandersi'])
    assert best(1, 2) == (1, 'Skull.jpg')                           # the entry of the name of today comes first
    assert best(2, 1) == (2, 'A Pelagornis sandersi.jpg')
    files[1] = ('Pelagornis miocaenus.jpg', 'Plate 7.pdf')
    assert best(1, 2) == (2, 'A Pelagornis sandersi.jpg')           # a scan waits until no entry has anything else
    assert best(1) == (1, 'Plate 7.pdf')
    files[1] = ('Pelagornis miocaenus.jpg',)
    assert best(1) is best(3) is best(None) is None
    files[1] = ('A. Smith.jpg', 'Pelagornis, old drawing.jpg', 'Wing of Pelagornis.jpg')
    assert best(1) == (1, 'Wing of Pelagornis.jpg')                 # the other name can be the one of a person
    assert pictures.first(['ACANTHACEAE_Ruellia_geminiflora_Kunth,_INMA_(MBML028556).pdf', 'Ruellia_geminiflora.jpg']) == 'Ruellia_geminiflora.jpg'
    assert pictures.first(['Ceoptera Size Comparison.svg', 'Ceoptera.jpg']) == 'Ceoptera.jpg'


@pytest.mark.parametrize('file, yes', [
    ('Northern Map Turtle.jpg', True), ("Barbour's Map Turtle kame.jpg", True), ('Dark Map-wing 01.jpg', True), ('Monachoides-kosovoensis-map-eur-nm-moll.jpg', False), ('Aconaemys sagei map.jpg', False),
    ('Hesperolinon disjunctum (Coast Range dwarf-flax) (7373434994).jpg', True), ('Northern Scrub Robin, Iron Range National Park, Queensland.jpg', True), ('Oxetocyon range.png', False), ('Oxetocyon_range_map.svg', False),
    ('Papilionanthe cylindrica (as Aerides cylindrica) Icon Pl Ind Orient 1744 (1852).jpg', True), ('Tricholoma triste-Icon-Mycol.-Tab-78.jpg', True), ('Reddish-brown spore print icon.png', False),
    ('Concavenator Skull diagram.svg', True), ('Siats meekerorum skeletal diagram.jpg', True), ('Commelina coelestis - Floral diagram.jpg', False), ('Pliosaurus size chart.png', False),
    ('Fruit tree of Garcinia hombroniana.JPG', True), ('A Novel Representation Of The Tree Of Life.png', False), ('Rosa Carte Blanche.jpg', True), ('Lygisaurus sesbrauna distribution.png', False),
    ("Formica serresi mâle 1937 N. Th. Holotype éch A64 x2,6 p.317 Pl. XXVI, Hyménoptères du Stampien d'Aix-en-Provence.pdf", True), ('BEGONIACEAE Begonia albidula Brade, INMA (MBML042430).pdf', True),
    ('Fossil plants - for students of botany and geology (IA cu31924085826125).pdf', False), ('Monographia generum aloes et mesembryanthemi (IA monographiagener01salm) (page 138 crop).jpg', True), ('Flora Graeca, Volume 4.djvu', False), ('Stamp of Kazakhstan 192.jpg', False),
    ('Rangemap-VegasValleyFrog.png', False), ('Ochlockoneerivermap.png', False), ('Boronia_bowmaniiDistMap17.png', False), ('Smoky White-toothed Shrew area.png', False), ('Tragopogon minor - Distribuzione.png', False),
    ('... host tree of Helixanthera obtusata (14530158821).jpg', False), ('Beloceras tenuistriatum (Oued Chebbi area, Morocco, Devonian).jpg', True),
])
def test_which_files_show_an_organism(file, yes):
    assert pictures.is_picture(file) == yes


@pytest.mark.parametrize('file, names, said', [
    ('Turanoceratops tardabilis life restoration.jpg', ['Turanoceratops tardabilis'], True),
    ('Ilokelesia Aguadagrandensis.png', ['Ilokelesia aguadagrandensis'], True),
    ('Tetrarhynchiidae - Isjuminella decorata.JPG', ['Isjuminella decorata'], True),
    ('Hydromyles_globulosa.jpeg', ['Hydromyles globulosus'], True),          # the same word with the ending of another gender
    ('Macropus goliah skull.jpg', ['Procoptodon goliah', 'Macropus goliah'], True),
    ('Cyclopteris rhomboidea - Fossils in the Arppeanum.JPG', ['Cyclopteris lobata'], False),
    ('Indosaurus.jpg', ['Indosaurus matleyi'], False),
    ('Edmontonia mount.jpg', ['Edmontonia longiceps'], False),
    ('Edmontonia.jpg', ['Edmontonia'], True), ('Edmontonia.jpg', ['Edmonton'], False),
    ('.jpg', ['', 'Quercus'], False),
])
def test_the_name_of_a_file_can_say_that_it_shows_the_species(file, names, said):
    assert pictures.names_it(file, names) is said
