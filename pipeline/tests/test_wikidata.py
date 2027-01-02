"""Is an entry of Wikidata, with its article and picture, about a point of our tree? A made-up tree with a few real names."""
import pytest

import facts
import pictures
import points
import wikidata

# (id, name, rank, what is inside). Ids with p are fossils. What has nothing inside is a tip.
TREE = ('o1', 'Eukaryota', 'domain', [
    ('o2', 'Opisthokonta', '', [
        ('o3', 'Metazoa', 'kingdom', [
            ('o4', 'Bilateria', '', [
                ('o5', 'Arthropoda', 'phylum', [('o6', 'Insecta', 'class', [('o7', 'Noctuidae', 'family', [('o8', 'Monarcha', 'genus', [('o9', 'Monarcha magicaria', 'species', [])])])])]),
                ('o10', 'Chordata', 'phylum', [('o11', 'Aves', 'class', [('o12', 'Monarchidae', 'family', [('o13', 'Monarcha castaneiventris', 'species', [])])])]),
                ('p14', 'Wiwaxiidae', 'family', [('p15', 'Wiwaxia', 'genus', [('p16', 'Wiwaxia corrugata', 'species', [])])])])]),
        ('o17', 'Fungi', 'kingdom', [('o18', 'Ascomycota', 'phylum', [('o19', 'Hypocreaceae', 'family', [('o20', 'Trichoderma viride', 'species', [])])])])]),
    ('o21', 'Archaeplastida', 'kingdom', [
        ('o22', 'Spermatophyta', '', [
            ('p23', 'Peltaspermophyta', 'phylum', [
                ('p24', 'Vojnovskyaceae', 'family', [('p25', 'Gaussia', 'genus', [('p26', 'Gaussia scutellata', 'species', [])])]),
                ('p27', 'Umkomasiaceae', 'family', [('p28', 'Umkomasia macleanii', 'species', [])])]),
            ('p29', 'Corystospermaceae', 'family', [('p30', 'Dicroidium', 'genus', [('p31', 'Dicroidium odontopteroides', 'species', [])])]),
            ('p32', 'Liliopsida', 'class', [
                ('p33', 'Arundo', 'genus', [('p34', 'Arundo goeppertii', 'species', [])]),
                ('o35', 'Arecaceae', 'family', [('o36', 'Gaussia maya', 'species', [])]),
                ('o37', 'Poaceae', 'family', [('o38', 'Arundo donax', 'species', [])])])])])])


@pytest.fixture
def tree(tmp_path, monkeypatch):
    lines = []

    def add(point, up):
        i, name, rank, inside = point
        line = [len(lines), up, 0, 0, rank, 0, 0, int(not inside), 0, i, name, '', '', '', '', 0, '']
        lines.append(line)
        below = [add(x, line[0]) for x in inside]
        line[5] = sum(x[5] for x in below) or 1
        line[6] = sum(x[6] for x in below) if below else int(i[0] == 'p')
        line[15] = len(lines) - line[0]
        return line
    add(TREE, -1)
    (tmp_path / 'points.tsv').write_text(''.join('\t'.join(map(str, x)) + '\n' for x in lines))
    monkeypatch.setattr(points, 'WORK', str(tmp_path))
    monkeypatch.setattr(pictures, 'older_names', lambda names: {})
    return points.Points()


def about(tree, i, *around, linked=False):
    """Is an entry with the same name and these groups around it about the point with this id?"""
    p = tree.id.index(i)
    return wikidata.same_organism(tree, p, [tree.name[p]], tree.rank[p], linked, {tree.name[p]}, frozenset(around))[0]


def test_groups_without_a_rank_that_hold_a_whole_phylum(tree):
    assert tree.wide == {'Opisthokonta', 'Bilateria', 'Spermatophyta'}


def test_a_moth_is_not_the_bird_of_the_same_name(tree):
    birds = 'Monarchidae', 'Aves', 'Chordata', 'Bilateria', 'Metazoa', 'Opisthokonta'
    assert not about(tree, 'o8', *birds)
    assert not about(tree, 'o8', *birds, linked=True)               # the numbers in Wikidata can be wrong as well
    assert about(tree, 'o8', 'Noctuidae', 'Insecta', 'Arthropoda', 'Bilateria', 'Metazoa', 'Opisthokonta')


def test_the_first_animals_are_in_another_group_in_every_list(tree):
    """Nobody knows for sure where Wiwaxia belongs. No group of Wikidata speaks against it."""
    assert about(tree, 'p15', 'Halwaxiida', 'Bilateria', 'Metazoa', 'Opisthokonta')
    assert not about(tree, 'p15', 'Hypocreaceae', 'Ascomycota', 'Fungi', 'Opisthokonta')


def test_a_fossil_plant_is_not_the_living_plant_of_the_same_name(tree):
    assert not about(tree, 'p25', 'Arecaceae', 'Liliopsida', 'Spermatophyta', 'Archaeplastida')


def test_lists_do_not_agree_about_the_seed_ferns(tree):
    """Umkomasiaceae is another family on our tree, but all of it died out. So this is no sign of another plant."""
    assert about(tree, 'p30', 'Umkomasiaceae', 'Peltaspermales', 'Spermatophyta', 'Archaeplastida')


def test_a_fossil_can_belong_to_a_living_genus(tree):
    """The fossil database only knows that this Arundo is one of the Liliopsida. The reeds are in there."""
    assert about(tree, 'p33', 'Poaceae', 'Poales', 'Spermatophyta', 'Archaeplastida')


class Items:
    """A few entries of Wikidata: their names, and the titles of their articles."""
    def __init__(self, names, titles={}):
        self.names, self.titles = names, titles


def test_an_entry_belongs_to_the_organism_that_has_the_name_today(tree):
    at = tree.id.index
    living, fossil = at('o38'), at('p34')                 # Arundo donax, and the fossil Arundo goeppertii that had the same name once
    items = Items({1: ('Arundo donax',), 2: ('Arundo',), 3: ('Arundo goeppertii',)}, {1: 'Arundo donax'})
    keeper = wikidata.keepers(tree, items, {fossil: 1, living: 1})
    assert keeper == {1: living}
    assert wikidata.taken(tree, items, fossil, 1, keeper) and not wikidata.taken(tree, items, living, 1, keeper)
    assert not wikidata.taken(tree, items, fossil, 2, {2: at('p33')})         # the article about its genus can stay, the page says so
    assert not wikidata.taken(tree, items, fossil, 3, keeper)                 # nobody else has this name


def test_a_fossil_with_the_name_of_a_living_species_is_another_species(tree):
    living, fossil = tree.id.index('o38'), tree.id.index('p34')
    tree.name[fossil] = 'Arundo donax'
    items = Items({1: ('Arundo donax',)}, {1: 'Giant reed'})
    for own in ({fossil: 1, living: 1}, {living: 1, fossil: 1}):
        keeper = wikidata.keepers(tree, items, own)
        assert keeper == {1: living} and wikidata.taken(tree, items, fossil, 1, keeper) and not wikidata.taken(tree, items, living, 1, keeper)
    tree.page[fossil] = 'Giant_reed'                                          # also if the tree files gave it the article
    assert wikidata.taken(tree, items, fossil, 1, wikidata.keepers(tree, items, {living: 1}))


def test_one_more_entry_with_the_name_of_two_organisms(tree):
    bird, moth = tree.id.index('o13'), tree.id.index('o9')
    tree.name[bird] = tree.name[moth] = 'Monarcha magicaria'                  # as if both had this name today. Entry 2 is about the moth
    items = Items({1: ('Monarcha magicaria',), 2: ('Monarcha magicaria',)})
    assert not wikidata.taken(tree, items, bird, 2, {1: bird, 2: moth})       # by its name it could be its only one
    assert wikidata.taken(tree, items, bird, 2, {1: bird, 2: moth}, True) and not wikidata.taken(tree, items, bird, 1, {1: bird, 2: moth}, True)


def test_the_tree_files_know_which_of_two_spellings_an_article_is_about(tree):
    """Wikipedia's article is called Agaricus silvicola, Wikidata writes Agaricus sylvicola, and both are on the tree."""
    one, two = tree.id.index('o9'), tree.id.index('o13')
    tree.name[one], tree.page[one], tree.name[two] = 'Agaricus silvicola', 'Agaricus_silvicola', 'Agaricus sylvicola'
    items = Items({1: ('Agaricus sylvicola',)}, {1: 'Agaricus silvicola'})
    keeper = wikidata.keepers(tree, items, {two: 1})
    assert keeper == {1: one} and not wikidata.taken(tree, items, one, 1, keeper) and not wikidata.taken(tree, items, two, 1, keeper)


def test_a_part_of_a_genus_has_two_names(tree):
    p = tree.id.index('o8')
    tree.name[p] = 'Epitonium (Acrilla)'
    assert wikidata.present(tree, p) == {'Epitonium (Acrilla)', 'Acrilla'}
    tree.name[p] = 'Conus (Dauciconus) multiliratus'
    assert wikidata.present(tree, p) == {'Conus (Dauciconus) multiliratus', 'Conus multiliratus'}


class Entries(Items):
    """Entries of Wikidata, made up. number -> names, groups around it, article, picture, number at iNaturalist"""
    def __init__(self, rows):
        super().__init__({i: r[0] for i, r in rows.items()}, {i: r[2] for i, r in rows.items() if r[2]})
        self.groups, self.linked, self.simple, self.called = {i: r[1] for i, r in rows.items()}, {}, {}, {}
        self.pictures, self.inat = ({i: [r[k]] for i, r in rows.items() if r[k]} for k in (3, 4))
        self.shows = {}
        for i, names in self.names.items():
            for name in names:
                self.called.setdefault(name, []).append(i)

    def around(self, i):
        return frozenset(self.groups[i])


def test_what_the_entry_of_a_new_name_lacks_comes_from_the_one_of_a_former_name(tree, monkeypatch):
    """The camphor tree is Camphora officinarum now. Wikidata has an entry for each name, and the article and the picture can still be at Cinnamomum camphora."""
    p, other, here = tree.id.index('o36'), tree.id.index('o38'), ['Arecaceae', 'Liliopsida']
    tree.name[p], tree.older[p] = 'Camphora officinarum', ['Cinnamomum camphora', 'Cinnamomum camphora glaucescens']
    rows = {1: (['Camphora officinarum'], here, '', '', '7'),
            2: (['Cinnamomum camphora'], here, 'Camphor tree', 'Camphor tree.jpg', '8'),
            3: (['Cinnamomum camphora glaucescens'], here, 'A part of it', 'A part of it.jpg', '9')}
    monkeypatch.setattr(wikidata, 'Items', lambda: Entries(rows))
    monkeypatch.setattr(facts, 'by_hand', lambda t: {})

    def told():
        found = facts.Facts(tree)
        facts.links(found, tree)
        return {key: value for key, (value, _) in found.of[p].items()}
    _, own, more, *_ = wikidata.match(tree)
    assert own[p] == 1 and more == {p: [2]}                                   # the third one is about a part of the species
    assert told() == {'page': 'Camphor tree', 'picture': 'Camphor tree.jpg', 'inat': '7'}
    rows[1] = (['Camphora officinarum'], here, 'Camphora officinarum', 'New.jpg', '')
    assert told() == {'page': 'Camphora officinarum', 'picture': 'New.jpg', 'inat': '8'}
    rows[1] = (['Camphora officinarum'], here, 'Camphora officinarum', 'LAURACEAE Camphora officinarum (MG1).pdf', '')
    assert told()['picture'] == 'Camphor tree.jpg'                            # a pressed plant is the second choice
    tree.page[p] = 'Camphor tree'                                             # the article in the tree files is found by the former name
    assert told()['page'] == 'Camphora officinarum'
    tree.page[p] = ''
    rows[1], tree.name[other] = (['Camphora officinarum'], here, '', '', ''), 'Cinnamomum camphora'
    assert told() == {}                                                       # another plant has the former name today
    rows[4] = (['Cinnamomum camphora'], ['Poaceae', 'Liliopsida'], 'Another plant', 'Another plant.jpg', '4')
    assert told() == {} and wikidata.match(tree)[1][other] == 4               # also if that one has a better entry
    tree.name[other], tree.older[other] = 'Cinnamomum verum', ['Cinnamomum camphora']
    del rows[4]
    assert told() == {}                                                       # or had that name as well, and nobody knows which of them is meant
    tree.older[other] = []
    assert told()['picture'] == 'Camphor tree.jpg'
    tree.id[p] = 'p36'
    assert told() == {}                                                       # old names in the fossil database are often those of other species as well


def test_the_article_of_a_point_brings_the_picture_of_its_entry(tree, monkeypatch):
    """Nothing in Wikidata has the name Citrus × sinensis, but the article in the tree files belongs to Citrus sinensis."""
    p = tree.id.index('o36')
    tree.name[p], tree.page[p] = 'Citrus × sinensis', 'Orange'
    monkeypatch.setattr(wikidata, 'Items', lambda: Entries({1: (['Citrus sinensis'], ['Arecaceae', 'Liliopsida'], 'Orange', 'Orange.jpg', '5')}))
    monkeypatch.setattr(facts, 'by_hand', lambda t: {})
    found = facts.Facts(tree)
    facts.links(found, tree)
    assert {key: value for key, (value, _) in found.of[p].items() if key in ('page', 'picture', 'inat')} == {'picture': 'Orange.jpg', 'inat': '5'}


def test_a_picture_can_be_at_the_entry_with_the_article_although_the_name_has_an_entry_of_its_own(tree, monkeypatch):
    """Padina pavonica has an empty entry. The one with its article and its picture is called Padina proovenica by mistake."""
    p = tree.id.index('o36')
    tree.name[p], tree.page[p] = 'Padina pavonica', 'Padina pavonica'
    rows = {1: (['Padina pavonica'], ['Arecaceae', 'Liliopsida'], '', '', ''), 2: (['Padina proovenica'], ['Arecaceae', 'Liliopsida'], 'Padina pavonica', 'Padina.jpg', '5')}
    entries = Entries(rows)
    monkeypatch.setattr(wikidata, 'Items', lambda: entries)
    monkeypatch.setattr(facts, 'by_hand', lambda t: {})

    def told():
        found = facts.Facts(tree)
        facts.links(found, tree)
        return {key: value for key, (value, _) in found.of[p].items()}
    assert told() == {'picture': 'Padina.jpg', 'inat': '5'}
    entries.groups[2] = ['Archaeplastida', 'Eukaryota']                       # a very large group is enough if nothing speaks against it
    assert told() == {'picture': 'Padina.jpg', 'inat': '5'}
    entries.groups[2] = ['Something else']
    assert 'picture' not in told()
    tree.name[tree.id.index('o38')], entries.groups[2] = 'Padina proovenica', ['Poaceae', 'Liliopsida']
    assert 'picture' not in told()                                            # something else here has that name, and so the picture is about it


def test_a_former_name_is_enough_within_a_class_if_nothing_else_had_it(tree, monkeypatch):
    """Bacillus megaterium is Priestia megaterium now, and the smallest group that our tree and Wikidata share are all bacteria."""
    p, other = tree.id.index('o36'), tree.id.index('o38')
    tree.name[p], tree.older[p] = 'Priestia megaterium', ['Bacillus megaterium']
    entries = Entries({1: (['Bacillus megaterium'], ['Liliopsida', 'Archaeplastida'], 'Priestia megaterium', 'Bacillus.jpg', '5')})
    monkeypatch.setattr(wikidata, 'Items', lambda: entries)
    assert wikidata.match(tree)[1].get(p) == 1
    tree.older[other] = ['Bacillus megaterium']
    assert p not in wikidata.match(tree)[1]                                   # two had that name
    tree.older[other], tree.older[p] = [], ['Bacillus']
    entries.names[1], entries.called = ['Bacillus'], {'Bacillus': [1]}
    assert p not in wikidata.match(tree)[1]                                   # names of genera are often given twice


def test_an_article_by_hand_can_be_about_the_genus(tree, monkeypatch):
    p = tree.id.index('p16')
    monkeypatch.setattr(wikidata, 'Items', lambda: Entries({1: (['Wiwaxia'], ['Metazoa'], 'Wiwaxia', 'Wiwaxia.jpg', '')}))
    monkeypatch.setattr(facts, 'by_hand', lambda t: {p: ('Wiwaxia', 1)})
    found = facts.Facts(tree)
    facts.links(found, tree)
    assert {key: value for key, (value, _) in found.of[p].items()} == {'page': 'Wiwaxia', 'pagefor': 'Wiwaxia', 'picture': 'Wiwaxia.jpg', 'picturefor': 'Wiwaxia'}


def test_a_wrong_article_can_be_taken_away_and_the_right_picture_stay(tree, monkeypatch):
    """Wikidata's entry of Brachinus baeticus has its picture, and the article of another beetle, Poecilus baeticus."""
    p = tree.id.index('o36')
    tree.name[p], tree.page[p] = 'Brachinus baeticus', 'Poecilus baeticus'
    monkeypatch.setattr(wikidata, 'Items', lambda: Entries({1: (['Brachinus baeticus'], ['Arecaceae', 'Liliopsida'], 'Poecilus baeticus', 'Brachinus baeticus.jpg', '5')}))
    for item, left in ((None, {'page': '-'}), (1, {'page': '-', 'picture': 'Brachinus baeticus.jpg', 'inat': '5'})):
        monkeypatch.setattr(facts, 'by_hand', lambda t: {p: ('-', item)})
        found = facts.Facts(tree)
        facts.links(found, tree)
        assert {key: value for key, (value, _) in found.of[p].items()} == left


@pytest.mark.parametrize('names, other, said', [
    (['Cyclopteris lobata'], 'Cyclopteris', True),                          # its genus
    (['Gorilla gorilla gorilla'], 'Gorilla gorilla', True),
    (['Archicebus achilles'], 'Archicebidae', True),
    (['Begonia monadelpha'], 'Begonia sect. Barya', True),
    (['Auxis rochei'], 'Auxis rochei rochei', True),                        # a part of it
    (['Styphelia tamminensis', 'Leucopogon tamminensis'], 'Leucopogon tamminensis var. australis', True),
    (['Canis rufus'], 'Canis lupus rufus', False),                          # other names of the same organism
    (['Chelonoidis becki'], 'Chelonoidis niger becki', False),
    (['Oncorhynchus clarkii henshawi', 'Oncorhynchus henshawi'], 'Oncorhynchus henshawi henshawi', False),
    (['Mycobacterium tuberculosis variant bovis'], 'Mycobacterium bovis', False),
    (['Necyria'], 'Lyropteryx (Necyria)', False),
    (['Citrus × sinensis'], 'Citrus sinensis', False),
    (['Priestia megaterium', 'Bacillus megaterium'], 'Bacillus megaterium', False),
    (['Umbilicus luteus'], 'Umbilicus luteus (Huds.)', False),              # with its author
    (['Parnassius apollo'], 'la papallona grisa', False),                   # no names at all
    (['Oligonychus ununguis'], 'Oligonychus ununguis mini pne', False),
    ([''], 'Quercus', False),
])
def test_an_entry_is_about_another_organism_only_if_its_name_says_so(names, other, said):
    assert wikidata.of_another(names, other) is said


def test_a_picture_of_the_species_at_the_entry_of_its_genus_needs_no_remark(tree, monkeypatch):
    p = tree.id.index('p16')
    monkeypatch.setattr(facts, 'by_hand', lambda t: {p: ('Wiwaxia', 1)})
    for file, left in (('Wiwaxia.jpg', {'picturefor': 'Wiwaxia'}), (f'{tree.name[p]} fossil.jpg', {})):
        monkeypatch.setattr(wikidata, 'Items', lambda: Entries({1: (['Wiwaxia'], ['Metazoa'], 'Wiwaxia', file, '')}))
        found = facts.Facts(tree)
        facts.links(found, tree)
        assert {key: value for key, (value, _) in found.of[p].items()} == {'page': 'Wiwaxia', 'pagefor': 'Wiwaxia', 'picture': file, **left}


def test_if_nobody_knows_which_species_a_drawing_shows_the_page_says_so(tree, monkeypatch):
    p = tree.id.index('p16')
    monkeypatch.setattr(facts, 'by_hand', lambda t: {})
    monkeypatch.setattr(wikidata, 'Items', lambda: Entries({1: ([tree.name[p]], ['Wiwaxia', 'Wiwaxiidae'], '', 'Drawing.jpg', '')}))
    for right, said in (('yes', {'picture': 'Drawing.jpg'}), ('genus', {'picture': 'Drawing.jpg', 'picturefor': 'Wiwaxia'}), ('no', {})):
        monkeypatch.setattr(pictures, 'curated', lambda name: [{'organism': tree.name[p], 'file': 'Drawing.jpg', 'right': right}])
        found = facts.Facts(tree)
        facts.links(found, tree)
        assert {key: value for key, (value, _) in found.of.get(p, {}).items()} == said
