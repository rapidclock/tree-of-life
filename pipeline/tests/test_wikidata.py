"""Is an entry of Wikidata, with its article and picture, about a point of our tree? A made-up tree with a few real names."""
import pytest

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
