"""Which species of the Catalogue of Life are new to the tree, and where they hang: on small invented lists."""
import collections
import os
import sys
import types

import pyarrow as pa
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import catalogue  # noqa: E402
import lists as other  # noqa: E402
from catalogue import (Groups, Kin, OnTree, emptied, find_missing, hang_new, names_of_parts, numbers_here, rename_parts, sort_out,  # noqa: E402
                       twice_there, under_older_names, without_members)
from common import catalogue_number  # noqa: E402
from doubles import MAYBE, OTHER, SAME, sound, stem, verdict  # noqa: E402
from hang import BROAD_GROUP, SPLIT_GROUP, Hang  # noqa: E402
from lists import Catalogue, Species, Wikipedia, families  # noqa: E402
from status import plain, spelling  # noqa: E402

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
    living = dict(parent=[at.get(up, 0) - 1 for _, _, up, *_ in here], label=[name if name.startswith('mrca') else f'ott{at[name]}' for name, *_ in here], unsure={}, also={}, gone={}, crosses=set(), stands={}, same={})
    cat = Catalogue.__new__(Catalogue)
    cat.again, cat.twin = {}, {}
    clean = lambda name: name.lstrip('#')
    cat.groups = {i: (clean(name), rank, up, name[0] == '#') for i, name, rank, up, *_ in listed if rank != 'species'}
    cat.name = {i: plain(clean(name)) for i, name, rank, *_ in listed if rank == 'species'}
    cat.up = {i: up for i, name, rank, up, *_ in listed if rank == 'species'}
    cat.accepted, cat.about, cat.fossil_lists = set(cat.name.values()), {}, set()
    cat.names, cat.parts = cat.accepted, set()
    cat.older, cat.within, cat.unclear = (collections.defaultdict(list, x or {}) for x in (older, within, unclear))

    def around(i, rank):
        return next((cat.groups[a][0] for a in cat.above(i) if cat.groups[a][1] == rank), '')
    cat.about = {i: Species(clean(name), 'Author, 1900', up, 'accepted', '', '', 'true' if name[0] == '#' else '', '', '1', around(i, 'family'), around(i, 'order')) for i, name, rank, up, *_ in listed if rank == 'species'}
    cat.details = lambda some: None
    cat.orders = lambda: [(name, cat.about[i].order) for i, name in cat.name.items()]
    return cat, living, tax, at


def tools(cat, living, tax, split_groups=None, homes=None, another=()):
    kin = Kin(cat, tax)
    tree = OnTree(living, tax, tax, dict(species={}, groups={}))
    hang = Hang(living, dict(tax), split_groups or {}, tax)
    return kin, tree, hang, Groups(cat, kin, hang, tree, list(another), set(), homes or {})


def alone(monkeypatch, links=(), authors=()):
    """The other lists say nothing but this. links: id of a missing species -> names on the tree. authors: name on the tree -> its authors."""
    monkeypatch.setattr(catalogue, 'other_lists', lambda *_: (dict(authors), dict(links), set(), {}))
    monkeypatch.setattr(catalogue, 'open_tree_links', lambda *_: None)
    monkeypatch.setattr(catalogue, 'wikidata_links', lambda *_: None)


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
    missing, another, _ = find_missing(cat, tree, kin, living)
    # not the extinct one. A fig has the same name as a snail that is on the tree, so the fig is missing.
    assert missing == {'FC4': 'Ficus ficus', 'FP4': 'Ficus benghalensis', 'CN4': 'Conus geographus', 'FP5': 'Ficus gracilis'}
    assert another == []                                        # "Conus textile" is the name of another accepted species
    cat.accepted.remove('Conus textile')
    missing, another, _ = find_missing(cat, tree, kin, living)
    assert 'CN4' not in missing and another == [('CN4', 'Conus textile', 'synonym')]


def test_what_died_out_lately(monkeypatch):
    """The Catalogue calls these extinct. The Red List knows that one of them died out after the year 1500 and that another one is alive."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    alone(monkeypatch)
    cat, living, tax, at = lists('', '\nCX, #Nesophontes, genus, CD\nCX2, #Nesophontes edithae, species, CX\nCX3, #Nesophontes vivus, species, CX\nCX4, #Nesophontes vetus, species, CX')
    kin, tree, hang, groups = tools(cat, living, tax)
    said = {'Nesophontes edithae': ('extinct', 'IUCN'), 'Nesophontes vivus': ('living', 'IUCN')}
    judge = lambda name: said.get(name) or (('extinct', 'Catalogue of Life') if name in ('Nesophontes vetus', 'Conus fossilis') else ('living', ''))
    missing, another, maybe = find_missing(cat, tree, kin, living, lambda name: judge(name)[1] in catalogue.KNOWN)
    assert {'CX2', 'CX3', 'CN4'} <= set(missing) and not {'CX4', 'CN5'} & set(missing)
    new, another, report, known, _ = sort_out(missing, maybe, cat, tree, kin, living, tax, tax, judge)
    assert {'CX2', 'CX3', 'CN4'} <= set(new) and known == {'CX2': 'extinct', 'CX3': 'living'}

    class TheGenusDiedOut:
        def match(self, name, *_):
            return name == 'Nesophontes'
    hang_new(['CX2', 'CX3', 'CN4'], known, cat, groups, hang, living, TheGenusDiedOut())
    here = hang.here[catalogue_number('CX2')]
    assert line(hang, here)[:2] == line(hang, hang.here[catalogue_number('CX3')])[:2] == ['Nesophontes', 'Conidae']
    assert living['gone'] == {here: ('Nesophontes edithae', 'IUCN')}


def test_a_fossil_with_the_name_of_something_alive(monkeypatch):
    """The Red List means the living fig Ficus concinna. The Catalogue also has a fossil snail with this name, so it is left out by its id."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [{'id': 'CX3', 'name': 'Nesophontes vivus'}] if name == 'catalogue_fossils.csv' else [])
    cat, living, tax, at = lists('', '\nCX, #Nesophontes, genus, CD\nCX3, #Nesophontes vivus, species, CX')
    kin, tree, hang, groups = tools(cat, living, tax)
    fossils = {r['id'] for r in catalogue.settled_by_hand('catalogue_fossils.csv', cat)}
    assert fossils == {'CX3'} and 'CX3' in find_missing(cat, tree, kin, living, lambda name: True)[0]
    missing = find_missing(cat, tree, kin, living, lambda name: True, fossils=fossils)[0]
    assert 'CX3' not in missing and 'CN4' in missing
    cat.name['CX3'] = 'Nesophontes edithae'             # a new release of the Catalogue gave the id to another species
    with pytest.raises(SystemExit, match='CX3'):
        list(catalogue.settled_by_hand('catalogue_fossils.csv', cat))


def test_a_name_that_is_no_species_of_its_own(monkeypatch):
    """The Catalogue has Bactrocera pantabanganiae and, by a spelling mistake, Bactrocera patabanganiae too."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [{'id': 'CN4', 'name': 'Conus geographus'}] if name == 'catalogue_mistakes.csv' else [])
    cat, living, tax, at = lists()
    kin, tree, hang, groups = tools(cat, living, tax)
    mistakes = {r['id'] for r in catalogue.settled_by_hand('catalogue_mistakes.csv', cat)}
    missing, another, _ = find_missing(cat, tree, kin, living, mistakes=mistakes)
    assert 'CN4' not in missing and 'FC4' in missing and not another


def test_the_table_of_mistakes_of_the_catalogue():
    rows = catalogue.curated('catalogue_mistakes.csv')
    names = {r['name'] for r in rows}
    assert len({r['id'] for r in rows}) == len(rows) and not {r['right'] for r in rows} & names
    assert all(r['right'] or r['why'] for r in rows)


def test_the_name_here_is_the_accepted_one_of_another_species(monkeypatch):
    """Astyanax multidens is the fish of Eigenmann on the tree, now Makunaima multidens. Pearson gave this name to another fish, so that one is missing."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    here, there = '\nConus multidens, species, Conus', '\nTX, Textilia, genus, CD\nTX2, Textilia multidens, species, TX\nCN8, Conus multidens, species, CN'

    def found(stands, pairs={}):
        cat, living, tax, at = lists(here, there)
        living.update(also={'Conus multidens': ['Textilia multidens', 'Conus dentatus']}, same={}, unlisted=set())
        living['stands'] = {at['Conus multidens']: 'Textilia multidens'} if stands else {}
        kin, tree, hang, groups = tools(cat, living, tax)
        dna = lambda names: types.SimpleNamespace(used={spelling('Conus multidens')})           # NCBI has the older name, as it often does
        older, *more = under_older_names(cat, tree, kin, living, hang.ranked, tax, {at['Conus multidens']}, pages((), ()), dna)
        missing, another, _ = find_missing(cat, tree, kin, living, pairs=pairs)
        new = ['CN8'] if 'CN8' in missing else []
        hang_new(new, {}, cat, groups, hang, living, NoGroupDiedOut(), older, *more)
        v = hang.here[at['Conus multidens']]
        return hang.ranked[at['Conus multidens']][0], line(hang, v)[0], new, living['also'], another
    name, genus, new, also, _ = found(True)
    assert (name, genus, new) == ('Textilia multidens', 'Conus', ['CN8']) and also == {'Textilia multidens': ['Conus multidens', 'Conus dentatus']}
    # by hand: the Catalogue has one species under both names
    name, _, new, _, another = found(True, {'CN8': {'Conus multidens': 'one'}})
    assert name == 'Textilia multidens' and not new and another == [('CN8', 'Conus multidens', 'synonym')]
    # nobody says that the name here stands for another species
    name, _, new, *_ = found(False)
    assert name == 'Conus multidens' and not new


def test_an_older_name_of_a_part_of_it_and_a_doubtful_one(monkeypatch):
    """Conus geographus is on the tree as Conus obesus, which the Catalogue gives to one of its subspecies. Ficus carica may be Ficus benghalensis."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    here = '\nConus obesus, species, Conus\nFicus indica, species, FICUS'
    cat, living, tax, at = lists(here, within={'CN4': ['Conus obesus']}, unclear={'FP4': ['Ficus indica']})
    kin, tree, hang, groups = tools(cat, living, tax)
    missing, another, maybe = find_missing(cat, tree, kin, living)
    assert another == [('CN4', 'Conus obesus', 'synonym')] and maybe == {'FP4': ['Ficus indica']}
    assert 'CN4' not in missing and 'FC4' in missing
    alone(monkeypatch)
    new, another, report, *_ = sort_out(missing, maybe, cat, tree, kin, living, tax, tax, lambda name: ('living', ''))
    assert 'FC4' in new and 'FP4' not in new and not another
    assert [r for r in report if r[0] == 'FP4'] == [('FP4', 'Ficus benghalensis', 'Author, 1900', 'perhaps on the tree under another name', 'Ficus indica')]


def test_a_list_joins_two_names_that_differ_by_a_letter(monkeypatch):
    """Zostera noltii is on the tree as Zostera noltei. But a list can also join two names that are not alike, and then it may be wrong."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    cat, living, tax, at = lists('\nConus geographicus, species, Conus\nFicus indica, species, FICUS')
    kin, tree, hang, groups = tools(cat, living, tax)
    missing, _, maybe = find_missing(cat, tree, kin, living)
    alone(monkeypatch, {'CN4': ['Conus geographicus'], 'FP4': ['Ficus indica']}, {'Conus geographicus': ['Somebody else, 1700']})
    new, another, report, *_ = sort_out(missing, maybe, cat, tree, kin, living, tax, tax, lambda name: ('living', ''))
    assert another == [('CN4', 'Conus geographicus', 'spelled differently')] and not {'CN4', 'FP4'} & set(new)
    assert [r[0] for r in report] == ['FP4']


def sorted_out(monkeypatch, i, here, there='', authors=(), change=None, older=None, **about):
    """What becomes of a missing species: 'new', 'perhaps' on the tree under another name, or the name that it has there. change: for the taxonomy."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    alone(monkeypatch, authors=authors)
    cat, living, tax, at = lists(here, there, older=older)
    cat.about[i] = cat.about[i]._replace(**about)
    if change:
        change(tax, at)
    kin, tree, hang, groups = tools(cat, living, tax)
    missing, _, maybe = find_missing(cat, tree, kin, living)
    new, another, report, *_ = sort_out(missing, maybe, cat, tree, kin, living, tax, tax, lambda name: ('living', ''))
    found = ['new'] * (i in new) + [f'{old}: {why}' for a, old, why in another if a == i] + [f'{note}: {old}' for a, _, _, note, old in report if a == i]
    assert len(found) == 1
    return found[0]


def test_nearly_the_same_word_in_the_same_genus(monkeypatch):
    """The tree has many names with a spelling mistake, and no list tells so: Bradybaena radicidola for Bradybaena radicicola."""
    here, perhaps = '\nConus geogrphus, species, Conus', 'perhaps on the tree under another name: Conus geogrphus'
    found = lambda *authors, here=here, **about: sorted_out(monkeypatch, 'CN4', here, authors={'Conus geogrphus': authors} if authors else (), **about)
    assert found() == perhaps                           # nobody knows who gave the other name
    assert found('Author, 1900') == 'Conus geogrphus: spelled differently'
    assert found('Author') == perhaps                   # one author can use two words that are nearly the same, in two years
    assert found('Author', author='Author') == perhaps
    assert found('Somebody, 1950') == 'new' and found('Somebody, 1950', 'Author, 1900') == 'Conus geogrphus: spelled differently'
    assert found(here='\nConus geographulus, species, Conus') == 'perhaps on the tree under another name: Conus geographulus'
    assert sorted_out(monkeypatch, 'CN4', '\nConus geographulus, species, Conus', authors={'Conus geographulus': ['Author, 1900']}) == (
        'perhaps on the tree under another name: Conus geographulus')                # another ending: this can be on purpose
    assert found(here='\nConus geminus, species, Conus') == 'new'
    assert found(here='\nFicus geogrphus, species, FICUS') == 'new'                # another genus


def test_the_family_of_a_name_in_open_trees_whole_list(monkeypatch):
    """The scarab beetles are not one branch on the tree, so the family is missing around Amphimallon altifrons. But Open Tree's list has it."""
    here = '\nCylinder, genus, Gastropoda\nCylinder geographa, species, Cylinder'
    assert sorted_out(monkeypatch, 'CN4', here) == 'new'

    def in_the_family(tax, at):
        tax[at['Cylinder']] = tax[at['Cylinder']][:4] + (at['Conidae'],)
    assert sorted_out(monkeypatch, 'CN4', here, change=in_the_family) == 'perhaps on the tree under another name: Cylinder geographa'
    assert sorted_out(monkeypatch, 'CN4', here, change=in_the_family, authors={'Cylinder geographa': ['(Author, 1900)']}) == 'Cylinder geographa: same author and year'
    assert sorted_out(monkeypatch, 'CN4', here, change=in_the_family, authors={'Cylinder geographa': ['Somebody, 1950']}) == 'new'


def test_a_species_that_was_in_another_family_of_the_superfamily(monkeypatch):
    """Many moths of the Erebidae were owlet moths (Noctuidae) before. Both families are in one superfamily."""
    here = '\nConoidea, superfamily, Neogastropoda\nTurridae, family, Conoidea\nTurris, genus, Turridae\nTurris geographa, species, Turris'
    there = '\nCO, Conoidea, superfamily, NG\nCD, Conidae, family, CO'
    assert sorted_out(monkeypatch, 'CN4', here, there) == 'perhaps on the tree under another name: Turris geographa'
    assert sorted_out(monkeypatch, 'CN4', here, there, {'Turris geographa': ['Somebody, 1950']}) == 'new'
    assert sorted_out(monkeypatch, 'CN4', here, there, {'Turris geographa': ['Author, 1900']}) == 'perhaps on the tree under another name: Turris geographa'
    another = there + '\nMU, Muricidae, family, NG\nMU1, Murex, genus, MU\nMU2, Murex geographus, species, MU1'
    assert sorted_out(monkeypatch, 'CN4', here, another) == 'new'               # a word that several species of the order have tells nothing


def test_a_species_that_is_there_as_a_subspecies_in_an_older_genus(monkeypatch):
    """Illiger's saddle-back tamarin, Leontocebus illigeri, is on the tree as Saguinus fuscicollis illigeri, and the Catalogue has that name as an older one."""
    here = '\nCylinder, genus, Conidae\nCylinder textilis, species, Cylinder\nCylinder textilis subsp. geographa, subspecies, Cylinder textilis\nCylinder textilis minor, subspecies, Cylinder textilis'
    found = lambda *older: sorted_out(monkeypatch, 'CN4', here, older={'CN4': list(older)})
    assert found() == found('Cylinder geographa') == found('Cylinder pulcher geographa') == 'new'
    assert found('Cylinder textilis geographa') == found('Cylinder textilis var. geographa', 'Cylinder textilis minor') == 'Cylinder textilis subsp. geographa: a subspecies or variety'
    assert found('Cylinder textilis minor') == 'Cylinder textilis minor: a subspecies or variety'


def test_names_that_look_alike_settled_by_hand(monkeypatch):
    """Lists say that Conus geographus and Ficus benghalensis are on the tree under another name, or may be. They are not, if somebody has looked it up. Nothing
    tells that Ficus mixta is there as Ficus permixta. And of two varieties the one with the very same word counts."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    here = ('\nConus obesus, species, Conus\nFicus permixta, species, FICUS\nFicus indica, species, FICUS'
            '\nFicus carica var. nova, varietas, Ficus carica\nFicus elastica var. novus, varietas, Ficus elastica')
    there = '\nFP6, Ficus mixta, species, FP\nFP7, Ficus nova, species, FP'
    cat, living, tax, at = lists(here, there, older={'CN4': ['Conus obesus']}, unclear={'FP4': ['Ficus indica']})
    kin, tree, hang, groups = tools(cat, living, tax)
    alone(monkeypatch)

    def found(pairs):
        missing, one, maybe = find_missing(cat, tree, kin, living, pairs=pairs)
        new, more, report, *_ = sort_out(missing, maybe, cat, tree, kin, living, tax, tax, lambda name: ('living', ''), pairs)
        return set(new), {(i, old) for i, old, _ in one + more}, {r[0] for r in report}
    new, under, left = found({})
    assert not {'CN4', 'FP4', 'FP7'} & new and 'FP6' in new and under == {('CN4', 'Conus obesus'), ('FP7', 'Ficus carica var. nova')} and left == {'FP4'}
    new, under, left = found({'CN4': {'Conus obesus': 'two'}, 'FP4': {'Ficus indica': 'two'}, 'FP6': {'Ficus permixta': 'one'}, 'FP7': {'Ficus carica var. nova': 'two'}})
    assert {'CN4', 'FP4'} <= new and under == {('FP6', 'Ficus permixta'), ('FP7', 'Ficus elastica var. novus')} and not left
    new, under, left = found({'CN4': {'Conus obesus': 'unclear'}, 'FP7': {'Ficus carica var. nova': 'two', 'Ficus elastica var. novus': 'two'}})
    assert 'FP7' in new and not under and left == {'CN4', 'FP4'}


def test_the_table_of_names_that_look_alike():
    rows = catalogue.curated('one_or_two.csv')
    assert {r['species'] for r in rows} == {'one', 'two', 'unclear'} and len({(r['id'], r['here']) for r in rows}) == len(rows)
    assert all(r['name'].count(' ') == 1 for r in rows)
    # the same name twice: the tree has this species by an accepted name that the next table replaces
    replaced = {r['name'] for r in catalogue.curated('namesakes.csv')}
    assert all(r['species'] == 'one' and r['name'] in replaced for r in rows if plain(r['here']) == r['name'])


def test_a_species_that_the_catalogue_has_twice(monkeypatch):
    """The tree has the common wasp as Vespula vulgaris. One list of the Catalogue calls it so, and another one Paravespula vulgaris."""
    def found(name, old, mine, theirs, in_catalogue=True, rest=()):
        cat, living, tax, at = lists(f'\n{old}, species, Conus', f'\nX1, {name}, species, CN' + (f'\nX2, {old}, species, CN' if in_catalogue else ''))
        cat.about['X1'] = cat.about['X1']._replace(author=mine)
        tree = OnTree(living, tax, tax, dict(species={}, groups={}))
        monkeypatch.setattr(other, 'ncbi_names', lambda: [('1', old, 'scientific name'), ('1', name, 'synonym'), *rest])
        monkeypatch.setattr(catalogue, 'accepted_authors', lambda names: {x: [theirs] for x in names if in_catalogue and theirs})
        return [(i, old) for i, old, _ in twice_there(['X1'], cat, tree, Kin(cat, tax))]
    assert found('Conus vulgaris', 'Textilia vulgaris', '(Linnaeus)', '(Linnaeus, 1758)') == [('X1', 'Textilia vulgaris')]
    assert found('Conus vulgare', 'Textilia vulgaris', 'Linnaeus, 1758', '(Linnaeus, 1758)') == [('X1', 'Textilia vulgaris')]
    # the one of Fabricius is another species than the one of Müller, which NCBI means
    assert not found('Conus cyaneus', 'Textilia cyanea', 'Fabricius, 1775', '(Müller, 1764)')
    # another word: NCBI may have joined two species. And nothing tells who described it
    assert not found('Conus vulgaris', 'Textilia communis', 'Linnaeus, 1758', '(Linnaeus, 1758)') and not found('Conus vulgaris', 'Textilia vulgaris', '', '(Linnaeus, 1758)')
    # the Catalogue does not have the name on the tree: then it is NCBI that tells who described it
    told = [('1', 'Textilia vulgaris (Linnaeus, 1758)', 'authority')]
    assert found('Conus vulgaris', 'Textilia vulgaris', 'Linnaeus, 1758', '', False, told) and not found('Conus vulgaris', 'Textilia vulgaris', 'Linnaeus, 1758', '', False)


def pages(names, titles):
    """Wikipedia with a page for each of these, or, if they come as a dictionary, with the page that is given for each."""
    return Wikipedia(*({x: {some[x] if isinstance(some, dict) else x} for x in some} for some in (names, titles)))


def under_old_name(here, listed, also, studied=(), known='', ncbi=(), wikipedia=(), gone='', titles=(), parts=()):
    """What becomes of species that the tree has under an older name. known: a name that Open Tree knows but leaves out of its tree, and its genus. ncbi,
    wikipedia: names that they use, titles: of Wikipedia's articles. gone: a name that once.py has taken out. parts: subspecies in the Catalogue."""
    cat, living, tax, at = lists(here, listed)
    cat.parts = set(parts)
    living.update(also=also, same={}, unlisted=set())
    if known:
        name, genus = known.split(', ')
        at[name] = 1000
        tax[1000] = (name, 'species', False, False, at[genus])
    before, parent = collections.Counter(living['parent'][1:]), living['parent']
    before = [before[v] for v in range(len(parent))]
    kin, tree, hang, groups = tools(cat, living, tax)
    if gone:
        living['same'][1000] = at[gone]
    dna = lambda names: types.SimpleNamespace(used={spelling(x) for x in ncbi if x in names})
    older, *more = under_older_names(cat, tree, kin, living, hang.ranked, tax, {at[x] for x in studied}, pages(wikipedia, titles), dna)
    hang_new([], {}, cat, groups, hang, living, NoGroupDiedOut(), older, *more)
    name = lambda o: hang.ranked[o][0]
    return {name(o): line(hang, v) for o, v in hang.here.items() if name(o).count(' ')}, living, at, {name(catalogue.ott(hang.label[v])) for v in emptied(hang.parent, before)}


def test_a_species_under_an_older_name_in_a_wrong_family():
    # Conus kiki was once called Oliva kiki. The tree has it by that name, so it stands among the olive snails.
    here, listed = '\nOlividae, family, Gastropoda\nOliva, genus, Olividae\nOliva kiki, species, Oliva', '\nCN7, Conus kiki, species, CN'
    where, living, at, out = under_old_name(here, listed, {'Oliva kiki': ['Conus kiki', 'Oliva tiki']})
    assert where['Conus kiki'][0] == 'Conus' and 'Oliva kiki' not in where
    assert living['also'] == {'Conus kiki': ['Oliva kiki', 'Oliva tiki']} and not living['same']             # it keeps its number
    assert living['unsure'] == {at['Oliva kiki'] - 1: BROAD_GROUP} and out == {'Oliva', 'Olividae'}
    # a study has found its place: then it is the genus that is out of date, not the place
    where, living, _, out = under_old_name(here, listed, {'Oliva kiki': ['Conus kiki']}, studied=['Oliva kiki'])
    assert where['Oliva kiki'][0] == 'Oliva' and not living['unsure'] and not out
    # a genus of the right family is good enough
    where, living, _, _ = under_old_name('\nLeptoconus, genus, Conidae\nLeptoconus kiki, species, Leptoconus', listed, {'Leptoconus kiki': ['Conus kiki']})
    assert where['Leptoconus kiki'][0] == 'Leptoconus' and living['also'] == {'Leptoconus kiki': ['Conus kiki']}


def test_a_species_under_an_older_name_that_open_tree_knows_by_its_accepted_one_too():
    here, listed = '\nLeptoconus, genus, Conidae\nLeptoconus kiki, species, Leptoconus\nLeptoconus a, species, Leptoconus', '\nCN7, Conus kiki, species, CN'
    also = lambda: {'Leptoconus kiki': ['Conus kiki']}
    where, living, at, out = under_old_name(here, listed, also(), known='Conus kiki, Conus')
    assert where['Conus kiki'][0] == 'Conus' and 'Leptoconus kiki' not in where and not out
    assert living['same'] == {at['Leptoconus kiki']: 1000} and living['also'] == {'Conus kiki': ['Leptoconus kiki']}
    # with a place from a study it only gets the accepted name and its number
    where, living, at, out = under_old_name(here, listed, also(), studied=['Leptoconus kiki'], known='Conus kiki, Conus')
    assert where['Conus kiki'][0] == 'Leptoconus' and living['same'] == {at['Leptoconus kiki']: 1000} and not living['unsure']
    # Open Tree has the accepted name in a genus of another kingdom with the same name: another organism
    where, living, at, out = under_old_name(here, listed + '\nFC9, Ficus kiki, species, FC', {'Leptoconus kiki': ['Ficus kiki']}, known='Ficus kiki, FICUS')
    assert where['Ficus kiki'][0] == 'Ficus' and where['Ficus kiki'][1] == 'Ficidae' and not living['same']


def test_an_older_name_that_may_be_the_newer_one():
    # some lists in the Catalogue are old: it has the butterfly Bicyclus anynana, known from hundreds of studies, as Mycalesis anynana
    here, listed = '\nLeptoconus, genus, Conidae\nLeptoconus kiki, species, Leptoconus\nLeptoconus a, species, Leptoconus', '\nCN7, Conus kiki, species, CN'
    stays = lambda here=here, **more: 'Conus kiki' not in under_old_name(here, listed, {next(x for x in ('Leptoconus kiki', 'Oliva kiki') if x in here): ['Conus kiki']}, **more)[0]
    knows = dict(known='Conus kiki, Conus')
    assert stays(**knows, ncbi=['Leptoconus kiki']) and not stays(**knows, ncbi=['Conus kiki']) and not stays(**knows, ncbi=['Conus kiki', 'Leptoconus kiki'])
    assert stays(**knows, gone='Leptoconus kiki')
    wrong = '\nOlividae, family, Gastropoda\nOliva, genus, Olividae\nOliva kiki, species, Oliva'           # in a wrong family it takes more than that
    assert not stays(wrong, ncbi=['Oliva kiki']) and stays(wrong, ncbi=['Oliva kiki'], wikipedia=['Oliva kiki']) and not stays(wrong, wikipedia=['Oliva kiki'])


def test_an_older_name_that_wikipedia_does_not_use_either():
    # Open Tree has the sperm whale as Physeter catodon. The Catalogue and Wikipedia call it Physeter macrocephalus.
    here, listed = '\nLeptoconus, genus, Conidae\nLeptoconus kiki, species, Leptoconus\nLeptoconus a, species, Leptoconus', '\nCN7, Conus kiki, species, CN'
    also = lambda: {'Leptoconus kiki': ['Conus kiki']}
    where, living, at, _ = under_old_name(here, listed, also(), wikipedia=['Conus kiki'], ncbi=['Leptoconus kiki'])
    assert where['Conus kiki'][0] == 'Conus' and 'Leptoconus kiki' not in where and living['also'] == {'Conus kiki': ['Leptoconus kiki']}
    assert living['label'][at['Leptoconus kiki'] - 1] == f"ott{at['Leptoconus kiki']}" and not living['same']            # it keeps its number
    for more in (dict(wikipedia=['Conus kiki', 'Leptoconus kiki']), dict(wikipedia=['Conus kiki'], titles=['Leptoconus kiki']), dict(wikipedia=['Leptoconus kiki']), {}):
        assert 'Leptoconus kiki' in under_old_name(here, listed, also(), **more)[0]              # Wikipedia uses the older name, or says nothing
    # the page has the accepted name as its title, but the older one in Wikidata
    same = dict(wikipedia={'Leptoconus kiki': 'Q1'}, titles={'Conus kiki': 'Q1'})
    assert 'Conus kiki' in under_old_name(here, listed, also(), **same)[0]
    # roselle: a page for each name. Then NCBI tells
    both = dict(wikipedia={'Leptoconus kiki': 'Q1'}, titles={'Conus kiki': 'Q2', 'Sea rose': 'Q1'})
    assert ['Conus kiki' in under_old_name(here, listed, also(), ncbi=x, **both)[0] for x in ([], ['Leptoconus kiki'], ['Conus kiki'])] == [False, False, True]
    # with a place from a study, or in its genus already, it only gets the name
    where, living, _, _ = under_old_name(here, listed, also(), wikipedia=['Conus kiki'], studied=['Leptoconus kiki'])
    assert where['Conus kiki'][0] == 'Leptoconus' and not living['unsure']
    where, living, _, _ = under_old_name('\nConus kikus, species, Conus', listed, {'Conus kikus': ['Conus kiki']}, wikipedia=['Conus kiki'])
    assert where['Conus kiki'][0] == 'Conus' and not living['unsure']
    # nobody else says anything, but the tree has it in the genus of its accepted name, with the species of Conus
    where, living, _, _ = under_old_name('\nOliva kiki, species, Conus', listed, {'Oliva kiki': ['Conus kiki']}, wikipedia=['Oliva kiki'])
    assert where['Conus kiki'][0] == 'Conus' and not living['unsure'] and living['also'] == {'Conus kiki': ['Oliva kiki']}
    # the place that goes with the accepted name is worse: an order, and the tree does not have the genus
    far = '\nXN, Xenus, genus, G\nXN1, Xenus kiki, species, XN'
    where, _, _, _ = under_old_name(here, far, {'Leptoconus kiki': ['Xenus kiki']}, wikipedia=['Xenus kiki'])
    assert where['Xenus kiki'][0] == 'Leptoconus'
    # its subspecies get the new name too, if the Catalogue has them
    more = here + '\nmrcaott1ott2, , Leptoconus kiki\nLeptoconus kiki minor, subspecies, mrcaott1ott2\nLeptoconus kiki major, subspecies, Leptoconus kiki'
    where, living, _, _ = under_old_name(more, listed, also(), wikipedia=['Conus kiki'], parts=['Conus kiki minor'])
    assert where['Conus kiki minor'][:3] == ['', 'Conus kiki', 'Conus'] and where['Leptoconus kiki major'][0] == 'Conus kiki'
    assert living['also'] == {'Conus kiki': ['Leptoconus kiki'], 'Conus kiki minor': ['Leptoconus kiki minor']}


def test_a_species_that_is_there_only_in_parts():
    """Open Tree has strains of "Borreliella burgdorferi" in several places. Everybody else calls the species Borrelia burgdorferi."""
    here, listed = '\nConus kiki 297, no rank - terminal, Conus\nConus kiki minor, subspecies, Ficus', '\nCN7, Leptoconus kiki, species, CN'

    def renamed(owners=dict([('Conus kiki', 'CN7')]), **more):
        cat, living, tax, at = lists(here, listed)
        tax[1000] = ('Conus kiki', 'species', False, False, at['Conus'])
        for part in ('Conus kiki 297', 'Conus kiki minor'):
            tax[at[part]] = (*tax[at[part]][:4], 1000)
        living['also'] = {'Conus kiki': ['Leptoconus kiki', 'Conus tiki'], 'Conus kiki minor': ['Conus minor']}
        tree, ranked = OnTree(living, tax, tax, dict(species={}, groups={})), dict(tax)
        dna = lambda names: types.SimpleNamespace(used={spelling(x) for x in more.get('ncbi', ()) if x in names})
        out = rename_parts(owners, cat, tree, living, ranked, tax, pages(more.get('known', ()), more.get('titles', ())), dna)
        assert tax[1000] == ranked[1000]
        return out, [ranked[at[x]][0] for x in ('Conus kiki 297', 'Conus kiki minor')] + [tax[1000][0]], living['also']
    now = ['Leptoconus kiki 297', 'Leptoconus kiki minor', 'Leptoconus kiki']
    also = {'Leptoconus kiki': ['Conus kiki', 'Conus tiki'], 'Leptoconus kiki minor': ['Conus kiki minor', 'Conus minor'], 'Leptoconus kiki 297': ['Conus kiki 297']}
    for more in (dict(titles=['Leptoconus kiki']), dict(known=['Leptoconus kiki']), dict(ncbi=['Leptoconus kiki'])):
        assert renamed(**more) == ({'Conus kiki': 'Leptoconus kiki'}, now, also)
    for more in ({}, dict(titles=['Conus kiki']), dict(ncbi=['Conus kiki', 'Leptoconus kiki']), dict(ncbi=['Leptoconus kiki'], titles=['Conus kiki']), dict(owners={})):
        assert not renamed(**more)[0]


def test_what_the_numbers_of_the_catalogue_stand_for():
    cat, living, tax, at = lists('\nLeptoconus, genus, Conidae\nLeptoconus kiki, species, Leptoconus', '\nCN7, Conus kiki, species, CN\nLV, Oliva, genus, NG')
    living['also'] = {'Leptoconus kiki': ['Conus kiki']}
    kin, tree, hang, groups = tools(cat, living, tax)
    hang_new(['FP4'], {}, cat, groups, hang, living, NoGroupDiedOut())
    numbers = numbers_here(['FC', 'FP', 'FC2', 'FP5', 'FC4', 'FP4', 'CN7', 'LV', 'G', 'P', 'old id'], cat, tree, kin, groups, hang, {})
    assert numbers == {'FC': at['Ficus'], 'FP': at['FICUS'], 'FC2': at['Ficus gracilis'], 'FP5': 0, 'FC4': 0, 'FP4': catalogue_number('FP4'), 'CN7': at['Leptoconus kiki'],
                       'LV': 0, 'G': at['Gastropoda'], 'P': at['Archaeplastida']}


def test_parts_of_a_species_get_its_new_name():
    also = {'Anas cyanoptera': ['Spatula cyanoptera', 'Anas rafflesi'], 'Anas acuta': ['Dafila acuta'], 'Aus bus': ['Cus bus']}
    names_of_parts(also, ['Anas cyanoptera septentrionalium', 'Anas cyanoptera subsp. orinoma', 'Anas acuta', 'Anas acuta acuta'])
    assert also.pop('Anas cyanoptera septentrionalium') == ['Spatula cyanoptera septentrionalium']
    assert also.pop('Anas cyanoptera subsp. orinoma') == ['Spatula cyanoptera subsp. orinoma']
    assert set(also) == {'Anas cyanoptera', 'Anas acuta', 'Aus bus'}        # the pintail itself is on the tree, and the last one is not there at all


def test_the_sign_of_a_cross_makes_no_difference(monkeypatch):
    """Many lists write a cross between two species without its sign."""
    monkeypatch.setattr(catalogue, 'curated', lambda name: [])
    more = '\nFPX, Ficus × mixta, species, FP\nFPY, Ficus × nova, species, FP\nFPZ, Ficus × medius, species, FP'
    cat, living, tax, at = lists('\nFicus mixta, species, FICUS\nFicus x medius, species, FICUS', more)
    kin, tree, hang, groups = tools(cat, living, tax)
    assert {'Ficus mixta', 'Ficus medius'} <= set(tree.now)
    assert not {'FPX', 'FPY', 'FPZ'} & set(find_missing(cat, tree, kin, living)[0])          # two are on the tree, and hardly anybody knows the third one
    assert {'FPX', 'FPY', 'FPZ'} & set(find_missing(cat, tree, kin, living, crosses={'Ficus nova', 'Ficus mixta'})[0]) == {'FPY'}         # it has an article
    hang_new(['FPY', 'FP4'], {}, cat, groups, hang, living, NoGroupDiedOut())
    v = hang.here[catalogue_number('FPY')]
    assert living['crosses'] == {v} and hang.ranked[catalogue_number('FPY')][0] == 'Ficus × nova' and line(hang, v)[:2] == ['Ficus', 'Moraceae']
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


def test_a_genus_that_is_a_part_of_another_one_here():
    """Nyssorhynchus is a genus in the Catalogue and a part of the genus Anopheles on the tree. New species go there."""
    here = '\nKioconus, subgenus, Conus\nKioconus a, species, Kioconus'
    listed = '\nKC, Kioconus, genus, CD\nKC2, Kioconus b, species, KC\nKX, Kioconus, genus, FD\nKX2, Kioconus c, species, KX'
    there, hang, _ = put(['KC2', 'KX2'], here, listed)
    assert there['KC2'][:3] == ['Kioconus', 'Conus', 'Conidae']
    assert there['KX2'][:2] == ['Kioconus', 'Ficidae'] and hang.count['genus'] == 1         # a genus of another family
    # a genus comes first: many have a part with their own name
    cat, living, tax, at = lists(here, listed)
    tax[at['Kioconus']] = ('Conus',) + tax[at['Kioconus']][1:]
    assert tools(cat, living, tax)[3].genus('CN') == at['Conus']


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


def test_groups_without_members():
    # name, rank, is there DNA of it?, number of the group around it, is it on the tree, and where
    rows = [('Metazoa', 'kingdom', False, None, 0), ('Gastropoda', 'class', False, 1, 1), ('Conus kiki', 'species', False, 2, 2),
            ('Prosobranchia', 'subclass', False, 2, 2),             # an old name
            ('Paedocyprididae', 'family', True, 1, 1), ('Paedocypris progenetica', 'species', True, 5, 1),          # a study has put the fish somewhere else
            ('Hadesarchaea', 'class', True, 1, 1),                  # only known from DNA
            ('Hauckia', 'genus', False, 1, 1), ('Chorasus', 'genus', False, 1, 1),          # the Catalogue accepts only the first one
            ('Spinicrus', 'genus', True, 1, 1), ('x Doritaenopsis', 'genus', True, 1, 1)]   # an older name of another genus, and a cross between two
    tax = {o: (name, rank, dna, False, up or 0) for o, (name, rank, dna, up, _) in enumerate(rows, 1)}
    parent, label = [-1] + [at for *_, at in rows], [''] + [f'ott{o}' for o in tax]
    out = without_members(parent, label, tax, tax, lambda name: name == 'Spinicrus', {'Hauckia', 'Prosobranchia'})
    assert {rows[v - 1][0] for v in out} == {'Prosobranchia', 'Paedocyprididae', 'Chorasus', 'Spinicrus', 'x Doritaenopsis'}
