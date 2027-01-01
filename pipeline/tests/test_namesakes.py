"""Which species does a name stand for, if two people gave it to different ones?"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import lists as other  # noqa: E402
import namesakes  # noqa: E402
from doubles import one_author  # noqa: E402
from namesakes import accepted, fitting, meant, stands_for, twice  # noqa: E402


class Says:
    """Stands in for status.Judge."""

    def __init__(self, *col, older=None, unclear=None, numbers=None):
        self.col, self.older, self.unclear, self.again = dict.fromkeys(col, 'living'), {old: {now} for old, now in (older or {}).items()}, unclear or {}, {}
        self.numbers = {x: (name, False) for x, name in (numbers or {}).items()}

    def knows(self, name):
        return name in self.col

    def current(self, name):
        return () if name in self.col else self.older.get(name, ())


def test_the_author_tells_which_of_several_species_it_is():
    some = [('Prunus amygdalus', '(Mill.) D.A.Webb'), ('Prunus avium', 'Rouchy')]
    fit = lambda some, *authors: sorted(fitting(some, authors))
    assert fit(some, '(Mill.) D.A.Webb, 1967') == ['Prunus amygdalus'] and fit(some, 'Rouchy') == ['Prunus avium']
    assert fit(some, '(Miller) Webb') == ['Prunus amygdalus']               # written in another way
    assert fit(some) == [] and fit(some, 'L., 1753') == [] and len(fit(some, 'Rouchy', '(Mill.) D.A.Webb')) == 2
    assert fit([('Cynanchica pyrenaica', 'Guss.'), ('Cynanchica pumila', 'Moris')], 'Guss., 1826, non Moris, 1828') == ['Cynanchica pyrenaica']
    assert fit([('Aus bus', 'Smith, 1900'), ('Aus cus', 'Smith, 1901')], 'Smith, 1900') == ['Aus bus']       # the year, if nothing else differs
    assert len(fit([('Aus bus', 'Smith, 1900'), ('Aus cus', 'Smith, 1900')], 'Smith, 1900')) == 2
    assert fit([('Aus bus', ''), ('Aus cus', 'L.')], 'L.') == ['Aus cus']


OWLFLY = [('Ululodes flavipes', '(Leach, 1815)', True)]


def test_what_ncbi_says_about_its_own_entry():
    """The Catalogue knows "Bubo flavipes" as an owlfly. NCBI has DNA of an owl with this name, and calls it Ketupa flavipes as well."""
    assert stands_for('Bubo flavipes', OWLFLY, ['(Hodgson, 1836)'], [], ['Ketupa flavipes']) == ('Ketupa flavipes', 'NCBI')
    assert stands_for('Bubo flavipes', OWLFLY, [], ['(Hodgson, 1836)'], ['Ketupa flavipes']) == ('Ketupa flavipes', 'NCBI')
    # the author fits, and the second word as well: the lists only disagree about the genus
    assert stands_for('Bubo flavipes', OWLFLY, ['(Leach, 1815)'], [], ['Ketupa flavipes']) == ('Ululodes flavipes', 'author')
    # no author, but the name in the Catalogue has another second word, and NCBI's other name has the same
    assert stands_for('Hydrophis gracilis', [('Hydrophis fasciatus', '', True)], [], [], ['Microcephalophis gracilis']) == ('Microcephalophis gracilis', 'NCBI')
    # NCBI's other name is one of several species that the name can be. It counts more than the author, who can be a mistake there
    some = [('Lachesilla quercus', 'Kolbe, 1880', True), ('Stenocaecilius quercus', 'Edwards, 1950', True)]
    assert stands_for('Caecilius quercus', some, [], ['Edwards, 1950'], ['Lachesilla quercus']) == ('Lachesilla quercus', 'NCBI')
    assert stands_for('Caecilius quercus', some, [], ['Edwards, 1950']) == ('Stenocaecilius quercus', 'author')
    assert stands_for('Andrena nigrifrons', [('Andrena tibialis', '', False), ('Andrena ovatula', '', False)], [], [], ['Andrena nigriceps']) == ('Andrena nigriceps', 'NCBI')


def test_nothing_but_the_name():
    """GBIF has many old names that nobody uses. If no list knows what their authors meant, then the name is taken as the Catalogue has it."""
    rows = [('Hypomyces rosellus', '(Bull.) Fr.', True)]
    assert stands_for('Dactylium dendroides', rows) == ('Hypomyces rosellus', '')
    assert stands_for('Dactylium dendroides', rows, ['Smith, 1900']) == ('Hypomyces rosellus', '')
    assert stands_for('Dactylium dendroides', rows + [('Aus bus', 'L.', True)]) == (None, '')
    # the Catalogue is sure of one of them only
    assert stands_for('Dactylium dendroides', rows + [('Aus bus', 'L.', False)], ['L.']) == ('Aus bus', 'author')


def test_what_other_lists_say_about_another_author():
    rows = [('Plocepasser mahali', 'Smith, 1836', True)]
    asked = []

    def others(*lists):
        return lambda authors: asked.append(list(authors)) or lists
    # one list, or the second one if the first says nothing: another species
    for lists in ([({'Pachyphantes superciliosus'}, set(), set())], [(set(), set(), set()), ({'Pachyphantes superciliosus'}, set(), set())]):
        assert stands_for('Ploceus superciliosus', rows, ['Shelley, 1873'], [], [], others(*lists)) == ('Pachyphantes superciliosus', 'other lists')
    assert asked == [['Shelley, 1873']] * 2
    assert stands_for('Atta columbica', [('Cephalotes columbicus', '(Forel, 1912)', True)], ['Guerin-Meneville, 1844'], [], [], others(({'Atta colombica'}, set(), set()))) == ('Atta colombica', 'other lists')
    asked.clear()
    # the author is the one of the Catalogue: no question
    assert stands_for('Ploceus superciliosus', rows, ['Smith, 1836'], [], [], others()) == ('Plocepasser mahali', 'author') and not asked
    # a list accepts the name by this author: a species of its own, unless only the genus has changed
    own = others(({'Ploceus superciliosus'}, set(), set()))
    assert stands_for('Ploceus superciliosus', rows, ['Shelley, 1873'], [], [], own) == ('', 'other lists')
    moved = [('Plocepasser superciliosus', 'Smith, 1836', True)]
    assert stands_for('Ploceus superciliosus', moved, ['Shelley, 1873'], [], [], own) == ('Plocepasser superciliosus', 'other lists')
    # but not if the list has that one as another species
    assert stands_for('Ploceus superciliosus', moved, ['Shelley, 1873'], [], [], others(({'Ploceus superciliosus'}, set(), {'Plocepasser superciliosus'}))) == ('', 'other lists')
    # the list has both authors under one species: it is that one
    assert stands_for('Ploceus superciliosus', rows, ['Shelley, 1873'], [], [], others(({'Aus bus'}, {'Plocepasser mahali'}, set()))) == ('Plocepasser mahali', 'other lists')
    # NCBI alone is often wrong about the author: another name counts only if it has the same second word
    assert stands_for('Ploceus superciliosus', rows, [], ['Shelley, 1873'], [], others(({'Aus bus'}, set(), set()))) == ('Plocepasser mahali', '')
    assert stands_for('Ploceus superciliosus', rows, [], ['Shelley, 1873'], [], others(({'Pachyphantes superciliosus'}, set(), set()))) == ('Pachyphantes superciliosus', 'other lists')


def test_which_name_is_accepted():
    judge = Says('Aus bus', 'Eus fus', older={'Cus dus': 'Aus bus'}, numbers={'if:1': 'Aus bus', 'worms:2': 'Eus fus'})
    assert accepted(judge, 'Aus bus') == ('Aus bus', False) and accepted(judge, 'Aus bus', ['if:1']) == ('Aus bus', True)
    assert accepted(judge, 'Aus bus', ['worms:2']) == ('Aus bus', False)
    assert accepted(judge, 'Cus dus') == ('Aus bus', False) and accepted(judge, 'Gus hus') == (None, False)
    assert accepted(judge, 'Gus hus', ['worms:2']) == ('Eus fus', True)     # an unknown name with a known number
    assert accepted(judge, 'Gus hus', ['worms:2', 'if:1']) == (None, False)
    # the number counts more than the author, and less than what NCBI says about its own entry, or what has been looked up by hand
    assert accepted(judge, 'Cus dus', ['worms:2'], 'Aus bus', 'author') == ('Eus fus', True)
    assert accepted(judge, 'Cus dus', ['worms:2'], 'Aus bus', 'NCBI') == ('Aus bus', False) and accepted(judge, 'Cus dus', ['if:1'], 'Aus bus', 'NCBI') == ('Aus bus', True)
    assert accepted(judge, 'Cus dus', ['worms:2'], '', 'by hand') == ('', 'by hand') and accepted(judge, 'Cus dus', [], '', 'other lists') == ('', False)
    assert accepted(judge, 'Cus dus', [], None) == ('Aus bus', False)       # nothing tells, so the name is taken as the Catalogue has it
    assert accepted(judge, 'Aus bus', [], 'Eus fus', 'by hand') == ('Eus fus', 'by hand')           # a list has the older name as an accepted one


def test_both_authors_count_more_than_another_name():
    """A Japanese herb. NCBI gives it an older name that the Catalogue has for another plant."""
    some = [('Corchoropsis crenata', '(Thunb.) Makino', False), ('Corchorus hirsutus', 'Makino', False)]
    assert stands_for('Corchoropsis tomentosa', some, ['(Thunb.) Makino'], ['(Thunb.) Makino, 1903'], ['Corchorus hirsutus']) == ('Corchoropsis crenata', 'author')
    assert stands_for('Corchoropsis tomentosa', some, ['(Thunb.) Makino'], [], ['Corchorus hirsutus']) == ('Corchorus hirsutus', 'NCBI')


@pytest.fixture
def lists(monkeypatch):
    """Stands in for the lists. Each test fills them."""
    said = dict(older_names={}, gbif_records={}, ncbi_records={}, index_fungorum={}, in_other_lists=({}, {}), curated=[])
    monkeypatch.setattr(namesakes, 'older_names', lambda names, again: said['older_names'])
    monkeypatch.setattr(namesakes, 'gbif_records', lambda ids: said['gbif_records'])
    monkeypatch.setattr(namesakes, 'ncbi_records', lambda ids: {i: said['ncbi_records'].get(i, (set(), {}, False)) for i in ids})
    monkeypatch.setattr(namesakes, 'index_fungorum', lambda: said['index_fungorum'])
    monkeypatch.setattr(namesakes, 'in_other_lists', lambda names: said['in_other_lists'])
    monkeypatch.setattr(namesakes, 'curated', lambda name: said['curated'])
    return said


def ask(judge, *species):
    """species: (name, its numbers)."""
    tax = {o: (name, 'species') for o, (name, _) in enumerate(species, 1)}
    return [x for _, x in sorted(meant(set(tax), tax, judge, {o: some for o, (_, some) in enumerate(species, 1)}).items())]


def test_records_of_other_lists(lists):
    """The author counts only if the record still has the name of the entry. What NCBI calls older names leads to an accepted species."""
    judge = Says('Ketupa flavipes', 'Ululodes flavipes', 'Aus bus', older={'Bubo flavipes': 'Ululodes flavipes', 'Strix flavipes': 'Ketupa flavipes', 'Cus dus': 'Aus bus'})
    lists['older_names'] = {'Bubo flavipes': OWLFLY, 'Cus dus': [('Aus bus', 'L.', True)]}
    lists['ncbi_records'] = {'5': ({'Bubo flavipes', 'Strix flavipes'}, {'Bubo flavipes': ['(Hodgson, 1836)']}, False)}
    lists['gbif_records'] = {'7': ('Bubo flavipes', '(Hodgson, 1836)'), '8': ('Bubo blakistoni', '(Hodgson, 1836)')}
    assert ask(judge, ('Bubo flavipes', ['ncbi:5', 'gbif:7']), ('Cus dus', []), ('Aus bus', []), ('Nemo nemo', [])) == [('Ketupa flavipes', False), ('Aus bus', False), ('Aus bus', False), (None, False)]
    # without NCBI, another list knows what the author meant
    lists['in_other_lists'] = {}, {'Bubo flavipes': [('Ketupa flavipes', '(Hodgson, 1836)', 'x'), ('Ululodes flavipes', '(Leach, 1815)', 'y')]}
    assert ask(judge, ('Bubo flavipes', ['gbif:7']))[0] == ('Ketupa flavipes', False) and ask(judge, ('Bubo flavipes', ['gbif:8']))[0] == ('Ululodes flavipes', False)
    # by hand
    lists['curated'] = [dict(id='1', name='Bubo flavipes', stands_for='')]
    assert ask(judge, ('Bubo flavipes', ['ncbi:5', 'gbif:7'])) == [('', 'by hand')]
    # the name can be the accepted one of another species, but not if nothing is known about the one here
    lists['curated'] = [dict(id='1', name='Aus bus', stands_for='Ketupa flavipes')]
    assert ask(judge, ('Aus bus', [])) == [('Ketupa flavipes', 'by hand')]
    for name, row in (('Bubo flavipes', dict(id='1', name='Bubo bubo', stands_for='')), ('Bubo flavipes', dict(id='1', name='Bubo flavipes', stands_for='Bubo bubo')),
                      ('Bubo flavipes', dict(id='2', name='Bubo flavipes', stands_for='')), ('Aus bus', dict(id='1', name='Aus bus', stands_for='')),
                      ('Aus bus', dict(id='1', name='Aus bus', stands_for='Aus bus'))):
        lists['curated'] = [row]
        with pytest.raises(SystemExit):
            ask(judge, (name, []))


def test_an_entry_that_ncbi_has_joined_with_another_one(lists):
    """DNA of a wolf spider from Pakistan. NCBI has joined its entry with the one of another spider, because that one had the same name once."""
    judge = Says('Lycosa pakistanensis', 'Alopecosa nigricans', older={'Lycosa nigricans': 'Lycosa pakistanensis'})
    lists['older_names'] = {'Lycosa nigricans': [('Lycosa pakistanensis', 'Butt, Anwar & Tahir, 2006', True)]}
    for joined, right in ((True, 'Lycosa pakistanensis'), (False, 'Alopecosa nigricans')):
        lists['ncbi_records'] = {'5': ({'Lycosa nigricans', 'Alopecosa nigricans'}, {'Lycosa nigricans': ['Simon, 1886']}, joined)}
        lists['gbif_records'] = {'7': ('Lycosa nigricans', 'Butt, Anwar & Tahir, 2006')}
        assert ask(judge, ('Lycosa nigricans', ['ncbi:5', 'gbif:7'])) == [(right, False)]
        assert ask(judge, ('Lycosa nigricans', ['ncbi:5'])) == [('Alopecosa nigricans', False)]             # nothing else tells
    # a tree mallow of the Canary Islands, or one of Syria? The joined entry does not tell
    judge = Says('Malva phoenicea', 'Malva acerifolia', unclear={'Lavatera phoenicea': {('Malva phoenicea', 'Vent.'), ('Malva acerifolia', 'Willd.')}})
    lists['older_names'] = {'Lavatera phoenicea': [('Malva phoenicea', 'Vent.', False), ('Malva acerifolia', 'Willd.', False)]}
    for joined, right in ((True, None), (False, 'Malva acerifolia')):
        lists['ncbi_records'] = {'5': ({'Lavatera phoenicea', 'Malva acerifolia'}, {'Lavatera phoenicea': ['Willd., 1814']}, joined)}
        assert ask(judge, ('Lavatera phoenicea', ['ncbi:5'])) == [(right, False)]


def test_another_record_of_index_fungorum(lists):
    """The Catalogue has an older name from one record, and the tree has it from another one."""
    judge = Says('Melampsora lini', 'Trametes hirsuta', older={'Uredo lini': 'Melampsora lini', 'Polyporus cinerascens': 'Trametes hirsuta'}, numbers={'if:1': 'Melampsora lini', 'if:9': 'Trametes hirsuta'})
    lists['older_names'] = {'Uredo lini': [('Melampsora lini', 'DC.', True)]}
    said = lambda *record: lists.update(index_fungorum={'2': record}) or ask(judge, ('Uredo lini', ['if:2']))[0][0]
    assert said('Schumach.', '2', 'Uredo lini') == ''                       # the name is in use: another fungus, which the Catalogue does not have
    assert said('Schumach.', '2', 'Trametes hirsuta') == 'Trametes hirsuta' == said('Schumach.', '2', 'Polyporus cinerascens') == said('Schumach.', '9', '')
    assert said('Schumach.', '2', 'Trametes nova') == ''
    assert said('Schumach.', '2', '') == 'Melampsora lini' == said('DC.', '2', '') == said('', '', '')            # nobody uses it
    assert ask(judge, ('Uredo lini', ['if:1'])) == [('Melampsora lini', True)]


def test_a_species_that_is_there_twice_by_the_names_of_ncbi(monkeypatch):
    """Khat is on the tree as Catha edulis and as Celastrus edulis, and the Catalogue does not say that these are one species. NCBI does."""
    khat = [('1', 'Catha edulis', 'scientific name'), ('1', 'Trigonotheca edule', 'synonym'), ('1', 'Catha forskalii', 'synonym')]
    wrong = [('2', 'Setophaga striata', 'scientific name'), ('2', 'Muscicapa striata', 'synonym')]          # the spotted flycatcher is no blackpoll warbler

    def found(*names, col=('Catha edulis',), stands=None, by_hand=(), records={}, **authors):
        tax = {i + 1: (name, 'species', False, False, 0) for i, name in enumerate(names)}
        called = lambda key: key.replace('_', ' ')
        told = {called(x): who for x, who in authors.items()}
        # NCBI has Celastrus edulis only together with its author. For an accepted name, the author that the Catalogue has counts more.
        by_ncbi = [('1', f"{x} {'Forssk.' if x in col else who}", 'authority') for x, who in told.items()]
        monkeypatch.setattr(other, 'ncbi_names', lambda: khat + wrong + by_ncbi)
        monkeypatch.setattr(namesakes, 'accepted_authors', lambda wanted: {x: [who] for x, who in told.items() if x in col and x in wanted})
        monkeypatch.setattr(namesakes, 'gbif_records', lambda wanted: {i: (i, who) for i, who in records.items() if i in wanted})
        at = {name: o for o, (name, *_) in tax.items()}
        monkeypatch.setattr(namesakes, 'curated', lambda table: [dict(id=str(at[name])) for name in by_hand])
        numbers = {at[name]: ['worms:5', f'gbif:{name}'] for name in records} | {at[name]: ['ncbi:1', 'gbif:5'] for name in names if name not in records}
        out = twice(set(tax), tax, Says(*col), {at[name]: (x, True) for name, x in (stands or {}).items()}, numbers)
        return {tax[o][0]: x for o, x in out.items()}
    who = dict(Catha_edulis='(Vahl) Endl.', Celastrus_edulis='Vahl', Trigonotheca_edule='(Vahl) Endl. ex X', Catha_forskalii='A.Rich.')
    both = 'Catha edulis', 'Celastrus edulis'
    assert found(*both, **who) == {'Celastrus edulis': ('Catha edulis', False)}
    assert found(*both, col=('Celastrus edulis',), **who) == {'Catha edulis': ('Celastrus edulis', False)}              # the accepted one stays
    assert found(*both, col=both, **who) == found(*both, col=(), **who) == {'Celastrus edulis': ('Catha edulis', False)}        # or the one that NCBI uses
    assert set(found(*both, 'Trigonotheca edule', 'Catha forskalii', **who)) == {'Celastrus edulis', 'Trigonotheca edule'}         # another word tells nothing
    assert not found(*both, Catha_edulis='(Vahl) Endl.') and not found(*both, Catha_edulis='(Vahl) Endl.', Celastrus_edulis='Forssk.')
    assert not found(*both, stands={'Celastrus edulis': 'Aus bus'}, **who)           # the Catalogue knows what it is
    assert not found(*both, stands={'Celastrus edulis': ''}, **who)                  # a species that the Catalogue does not know
    assert not found(*both, by_hand=['Celastrus edulis'], **who)                     # settled in curated/namesakes.csv

    # The Catalogue has the name that stays as an older one of Dillonia edulis. Then the other one stands for that as well.
    now = dict(Dillonia_edulis='(Vahl) X'), {'Catha edulis': 'Dillonia edulis'}
    assert found(*both, col=('Dillonia edulis',), stands=now[1], **now[0], **who) == {'Celastrus edulis': ('Dillonia edulis', False)}
    assert not found(*both, col=('Dillonia edulis',), stands=now[1], Dillonia_edulis='X', **who)

    # If the tree has the name from GBIF, then the author there counts too: NCBI means a green alga by "Achnanthes obliqua", and GBIF a diatom.
    assert found(*both, records={'Celastrus edulis': 'Vahl, 1790'}, **who) == found(*both, records={'Celastrus edulis': ''}, **who) == found(*both, **who)
    assert not found(*both, records={'Celastrus edulis': 'Forssk., 1775'}, **who)
    assert not found('Setophaga striata', 'Muscicapa striata', col=('Setophaga striata', 'Muscicapa striata'), Setophaga_striata='(Pallas, 1764)')     # no author
    birds = dict(Setophaga_striata='(Forster, 1772)', Muscicapa_striata='(Pallas, 1764)')
    assert not found('Setophaga striata', 'Muscicapa striata', col=('Setophaga striata', 'Muscicapa striata'), **birds)


def test_the_author_of_a_species_that_moved_to_another_genus():
    assert one_author(['(Vahl) Endl., 1841'], ['Vahl, 1790'])                   # Endlicher moved khat to another genus in 1841, and Vahl had described it in 1790
    assert one_author(['(Vahl, 1790)'], ['Vahl, 1790']) and one_author(['(Vahl)'], ['Vahl'])
    assert not one_author(['(Vahl) Endl., 1841'], ['Endl., 1841'])              # the brackets count
    assert not one_author(['(Vahl) Endl.'], ['Forssk.']) and not one_author([], ['Vahl'])
    assert not one_author(['(Linnaeus, 1758)'], ['(Linnaeus, 1767)'])
