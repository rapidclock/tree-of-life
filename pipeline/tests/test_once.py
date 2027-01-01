"""Each species once: the rules of once.py on small invented trees."""
import os
import sys
from difflib import SequenceMatcher

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import once  # noqa: E402
from common import adopt, curated, ott  # noqa: E402
from namesakes import accepted  # noqa: E402
from once import Dna, each_once, is_species  # noqa: E402
from status import plain, spelling  # noqa: E402

# name, rank, group around it. A * before the name: there is DNA of it. Ids are 1, 2, 3 ...
FROGS = '''Amphibia, class
Hylidae, family, Amphibia
Scinax, genus, Hylidae
Scinax ruber, species, Scinax
Scinax carnevallii, species, Scinax
Scinax carnevallii minor, subspecies, Scinax carnevallii
Ololygon, genus, Hylidae
Ololygon carnevallii, species, Ololygon
Ololygon perpusilla, species, Ololygon'''


class Says:
    """Stands in for status.Judge. older: other name -> accepted one. weak: the same, but only from other lists. part: names of a part of a species only.
    unclear: name -> (accepted one, author) for each species that has it. lower: name of a part of another species -> accepted one."""

    def __init__(self, *accepted, older=None, weak=None, part=(), numbers=None, fungi=(), unclear=None, lower=None):
        self.names, self.older, self.part, self.fungi, self.unclear, self.lower = set(accepted), older or {}, set(part), set(fungi), unclear or {}, lower or {}
        self.crosses = {}
        self.more, self.numbers = {old: (now,) for old, now in (weak or {}).items()}, {x: (name, False) for x, name in (numbers or {}).items()}

    def knows(self, name):
        return name in self.names

    def current(self, name):
        return () if name in self.names else (self.older[name],) if name in self.older else self.more.get(name, ())

    def only_part(self, name):
        return name in self.part


class Ncbi:
    """Stands in for Dna. used: names that NCBI uses. two: pairs that it has as two species."""

    def __init__(self, used=(), two=()):
        self.used, self.two = {spelling(x) for x in used}, [set(x) for x in two]

    def apart(self, a, b, akin=True):
        return {a, b} in self.two


def once_each(here, judge, hang='', studies=(), unsure=(), known=None, numbers=None, scattered=(), told=None, **ncbi):
    """hang: "a > b" puts a into b on the tree, whatever the list of groups says. Everything is told by names here. told: name -> what namesakes.py says.
    Returns the tree (name -> the one around it), the other names, what went (name -> what stays), what is unsure, and the list of groups."""
    here = [[x.strip() for x in line.split(',')] + [''] for line in here.splitlines()]
    at = {name.lstrip('*'): i + 1 for i, (name, *_) in enumerate(here)}
    tax = {at[name.lstrip('*')]: (name.lstrip('*'), rank, name[0] == '*', False, at.get(up, 0)) for name, rank, up, *_ in here}
    up = {name: tax[o][4] for name, o in at.items()}
    up.update((a.strip(), at[b.strip()]) for a, b in (x.split('>') for x in hang.split(',') if x))
    order, left = [0], dict(up)
    while left:
        for name, a in list(left.items()):
            if a in order:
                order.append(at[name])
                del left[name]
    parent, label = [-1] + [order.index(up[tax[o][0]]) for o in order[1:]], [''] + [f'ott{o}' if tax[o][0] not in scattered else f'mrcaott{o}ott99' for o in order[1:]]
    unsure = {at[x]: 1 for x in unsure}
    stands = {o: accepted(judge, plain(name), (numbers or {}).get(name, ()), *(told or {}).get(name, ())) for o, (name, *_) in tax.items()}
    parent, label, also, went = each_once(parent, label, tax, judge, unsure, stands, {at[x] for x in studies}, known or {}, {x: at[x] for x in scattered}, lambda names: Ncbi(**ncbi))
    assert all(p < v for v, p in enumerate(parent)) and len(set(filter(None, label))) == len(list(filter(None, label)))
    name = lambda v: tax[ott(label[v])][0] if ott(label[v]) else ''
    return {name(v): name(parent[v]) for v in range(1, len(label)) if ott(label[v])}, also, {tax[a][0]: tax[b][0] for a, b in went.items()}, {tax[o][0] for o in unsure}, {x[0]: x for x in tax.values()}


OLOLYGON = Says('Ololygon carnevallii', 'Ololygon perpusilla', 'Scinax ruber', older={'Scinax carnevallii': 'Ololygon carnevallii'})


def test_an_older_name_goes_and_what_it_holds_stays():
    tree, also, went, *_ = once_each(FROGS, OLOLYGON)
    assert 'Scinax carnevallii' not in tree and tree['Ololygon carnevallii'] == 'Ololygon'
    assert tree['Scinax carnevallii minor'] == 'Ololygon carnevallii'
    assert also == {'Ololygon carnevallii': ['Scinax carnevallii']} and went == {'Scinax carnevallii': 'Ololygon carnevallii'}


def test_the_accepted_name_takes_the_place_that_a_study_gave_to_the_older_one():
    near = 'Scinax carnevallii > Scinax ruber'
    tree, *_, unsure, _ = once_each(FROGS, OLOLYGON, near, studies=['Scinax carnevallii'], unsure=['Ololygon carnevallii'])
    assert tree['Ololygon carnevallii'] == 'Scinax ruber' and tree['Scinax carnevallii minor'] == 'Ololygon carnevallii' and not unsure
    # it is enough that a study has placed a subspecies
    assert once_each(FROGS, OLOLYGON, near, studies=['Scinax carnevallii minor'])[0]['Ololygon carnevallii'] == 'Scinax ruber'
    # not if a study has placed the accepted one as well, or if the place of the older one is known from its group alone
    assert once_each(FROGS, OLOLYGON, near, studies=['Scinax carnevallii', 'Ololygon carnevallii'])[0]['Ololygon carnevallii'] == 'Ololygon'
    assert once_each(FROGS, OLOLYGON, near, studies=['Scinax carnevallii'], unsure=['Scinax carnevallii'])[0]['Ololygon carnevallii'] == 'Ololygon'


def test_both_stay_if_ncbi_has_two_species():
    tree, also, went, *_ = once_each(FROGS, OLOLYGON, two=[('Scinax carnevallii', 'Ololygon carnevallii')])
    assert 'Scinax carnevallii' in tree and 'Ololygon carnevallii' in tree and not also and not went


def test_namesakes_of_another_class_stay():
    """A beetle can have the same name as a moss."""
    here = '''Insecta, class
Carabidae, family, Insecta
Georgia, genus, Carabidae
Georgia minor, species, Georgia
Bryopsida, class
Tetraphis, genus, Bryopsida
Tetraphis minor, species, Tetraphis'''
    judge = Says('Tetraphis minor', older={'Georgia minor': 'Tetraphis minor'}, numbers={'if:1': 'Tetraphis minor'})
    tree, also, *_ = once_each(here, judge)
    assert 'Georgia minor' in tree and 'Tetraphis minor' in tree and not also
    # unless the number of its record proves that it is the same one, in a wrong group
    numbers = {'Georgia minor': ['gbif:5', 'if:1']}
    assert 'Georgia minor' in once_each(here, judge, numbers=numbers)[0]
    assert 'Georgia minor' not in once_each(here, judge, numbers={**numbers, 'Tetraphis minor': ['if:1']})[0]


PEA = '''Fabaceae, family
Pisum, genus, Fabaceae
Pisum abyssinicum, species, Pisum
*Pisum sativum, species, Pisum
*Pisum elatius, species, Pisum'''


def test_without_the_accepted_name_the_best_known_older_one_stays():
    judge = Says(older=dict.fromkeys(('Pisum abyssinicum', 'Pisum sativum', 'Pisum elatius'), 'Lathyrus oleraceus'))
    tree, also, went, *_ = once_each(PEA, judge, known={'Pisum sativum': 100, 'Pisum abyssinicum': 3})
    assert also == {'Pisum sativum': ['Pisum abyssinicum', 'Pisum elatius', 'Lathyrus oleraceus']} and set(went.values()) == {'Pisum sativum'}
    assert set(tree) == {'Fabaceae', 'Pisum', 'Pisum sativum'}
    # without Wikipedia: one with DNA, then one that is not only a name of a part of the species
    assert list(once_each(PEA, judge)[1]) == ['Pisum elatius']
    judge.part.add('Pisum elatius')
    assert list(once_each(PEA, judge)[1]) == ['Pisum sativum']


def test_an_older_name_alone_gets_the_accepted_one_as_its_other_name():
    tree, also, went, *_ = once_each('Pisum, genus\nPisum sativum, species, Pisum', Says(older={'Pisum sativum': 'Lathyrus oleraceus'}))
    assert 'Pisum sativum' in tree and also == {'Pisum sativum': ['Lathyrus oleraceus']} and not went


def test_a_name_that_only_secondary_lists_call_older_stays_if_ncbi_uses_it():
    """The Catalogue has some old lists, such as the one of butterflies. Then the newer name is the one that it does not know."""
    here = '''Nymphalidae, family
Maniola, genus, Nymphalidae
Maniola interposita, species, Maniola
Hyponephele, genus, Nymphalidae
Hyponephele interposita, species, Hyponephele'''
    weak = Says('Maniola interposita', weak={'Hyponephele interposita': 'Maniola interposita'})
    assert once_each(here, weak)[2] == {'Hyponephele interposita': 'Maniola interposita'}
    tree, also, went, *_ = once_each(here, weak, used=['Hyponephele interposita'])
    assert went == {'Maniola interposita': 'Hyponephele interposita'} and also == {'Hyponephele interposita': ['Maniola interposita']}
    assert once_each(here, weak, used=['Hyponephele interposita', 'Maniola interposita'])[2] == {'Hyponephele interposita': 'Maniola interposita'}
    # If the Catalogue itself calls it an older name, both NCBI and Wikipedia must use it, and not the accepted one.
    sure = Says('Maniola interposita', older={'Hyponephele interposita': 'Maniola interposita'})
    assert once_each(here, sure, used=['Hyponephele interposita'])[2] == {'Hyponephele interposita': 'Maniola interposita'}
    known = {'Hyponephele interposita': 9}
    assert once_each(here, sure, used=['Hyponephele interposita'], known=known)[2] == {'Maniola interposita': 'Hyponephele interposita'}
    assert once_each(here, sure, used=['Hyponephele interposita'], known={**known, 'Maniola interposita': 1})[2] == {'Hyponephele interposita': 'Maniola interposita'}


def test_a_species_that_holds_the_other_one():
    here = FROGS.replace('Scinax carnevallii minor, subspecies, Scinax carnevallii', 'Hyla x, species, Hylidae')
    # the older name inside the accepted one: nothing is left in there, and the species stays
    tree, *_ = once_each(here, OLOLYGON, 'Scinax carnevallii > Ololygon carnevallii')
    assert tree['Ololygon carnevallii'] == 'Ololygon' and 'Scinax carnevallii' not in tree
    # the accepted one inside the older name: it takes its place, with everything that is in there
    tree, *_ = once_each(here, OLOLYGON, 'Ololygon carnevallii > Scinax carnevallii, Hyla x > Scinax carnevallii')
    assert tree['Ololygon carnevallii'] == 'Scinax' and tree['Hyla x'] == 'Ololygon carnevallii'


def test_a_species_that_is_here_in_parts():
    """The barn owl has no point of its own, because its subspecies are not one branch. An older name of it goes, unless there is DNA: that is one more part."""
    here = '''Tytonidae, family
Tyto, genus, Tytonidae
Tyto alba, species, Tyto
Tyto alba alba, subspecies, Tyto alba
Tyto insularis, species, Tyto
*Tyto detorta, species, Tyto'''
    judge = Says('Tyto alba', older={'Tyto insularis': 'Tyto alba', 'Tyto detorta': 'Tyto alba'})
    tree, also, went, *_ = once_each(here, judge, scattered=['Tyto alba'])
    assert set(tree) == {'Tytonidae', 'Tyto', 'Tyto alba alba', 'Tyto detorta'}
    assert also == {'Tyto alba': ['Tyto insularis']} and went == {'Tyto insularis': 'Tyto alba'}
    assert 'Tyto insularis' in once_each(here, judge, scattered=['Tyto alba'], studies=['Tyto insularis'])[0]


def test_forms_of_fungi_go_if_their_species_is_here():
    here = '''Parmeliaceae, family
Parmelia, genus, Parmeliaceae
Parmelia saxatilis, species, Parmelia
Parmelia saxatilis f. saxatilis, no rank - terminal, Parmelia
Parmelia saxatilis b minor, no rank - terminal, Parmelia
*Parmelia saxatilis LG12, no rank - terminal, Parmelia
Parmelia furfuracea f. nuda, no rank - terminal, Parmelia
Parmelia vittata f. alpestris, no rank - terminal, Parmelia
Pseudevernia, genus, Parmeliaceae
Pseudevernia furfuracea, species, Pseudevernia
Parmeliopsis, genus
Parmeliopsis vittata, species, Parmeliopsis'''
    judge = Says('Parmelia saxatilis', 'Pseudevernia furfuracea', 'Parmeliopsis vittata', older={'Parmelia furfuracea': 'Pseudevernia furfuracea', 'Parmelia vittata': 'Parmeliopsis vittata'})
    tree, also, went, *_ = once_each(here, judge)
    assert went == {'Parmelia saxatilis f. saxatilis': 'Parmelia saxatilis', 'Parmelia saxatilis b minor': 'Parmelia saxatilis', 'Parmelia furfuracea f. nuda': 'Pseudevernia furfuracea'}
    assert 'Parmelia saxatilis LG12' in tree                # a strain with DNA
    assert 'Parmelia vittata f. alpestris' in tree          # its species, by this name, is in another family
    assert not also


def test_leftovers_of_a_note_behind_a_name():
    """Open Tree has "Clitocybe dunensis int" and "Telostegus schwarzi prep" ("in preparation") as species inside the species."""
    here = '''Telostegus, genus
Telostegus schwarzi, species, Telostegus
Telostegus schwarzi prep, species, Telostegus schwarzi
Gallinula, genus
Gallinula nesiotis, species, Gallinula
Gallinula nesiotis nesiotis, species, Gallinula nesiotis
*Gallinula nesiotis comeri, subspecies, Gallinula nesiotis
Telostegus schwarzi x niger, species, Telostegus
Telostegus nemo prep, species, Telostegus'''
    tree, also, went, *_ = once_each(here, Says('Telostegus schwarzi', 'Gallinula nesiotis'))
    assert went == {'Telostegus schwarzi prep': 'Telostegus schwarzi'} and len(tree) == 8 and not also


def test_forms_whose_own_name_is_known():
    """The Catalogue knows "Lecidea rivulosa f. kochiana" as a name of another species than Lecidea rivulosa, which it does not know."""
    here = '''Fuscideaceae, family
Lecidea, genus, Fuscideaceae
Lecidea rivulosa f. kochiana, no rank - terminal, Lecidea
Fuscidea, genus, Fuscideaceae
Fuscidea kochiana, species, Fuscidea'''
    judge = Says('Fuscidea kochiana', lower={'Lecidea rivulosa kochiana': 'Fuscidea kochiana'})
    assert once_each(here, judge)[2] == {'Lecidea rivulosa f. kochiana': 'Fuscidea kochiana'}


ALMOND = '''Rosaceae, family
Prunus, genus, Rosaceae
Prunus amygdalus, species, Prunus
Prunus avium, species, Prunus
Prunus dulcis, species, Prunus'''
UNCLEAR = {'Prunus dulcis': {('Prunus amygdalus', '(Mill.) D.A.Webb'), ('Prunus avium', 'Rouchy')}}


def test_it_is_known_which_of_several_species_a_name_stands_for():
    judge = Says('Prunus amygdalus', 'Prunus avium', unclear=UNCLEAR)
    tree, also, went, *_ = once_each(ALMOND, judge, told={'Prunus dulcis': ('Prunus amygdalus', 'author')})
    assert went == {'Prunus dulcis': 'Prunus amygdalus'} and also == {'Prunus amygdalus': ['Prunus dulcis']}
    # or that it is none of them
    assert 'Prunus dulcis' in once_each(ALMOND, judge, told={'Prunus dulcis': ('', 'other lists')})[0]
    # if nothing tells, then it stays if there is DNA of something
    assert 'Prunus dulcis' in once_each(ALMOND.replace('Prunus dulcis', '*Prunus dulcis'), judge)[0]


def test_a_name_that_stands_for_another_species_than_in_the_catalogue():
    """The tawny fish owl was on the tree twice, as Bubo flavipes and Ketupa flavipes, because an owlfly once had the same name."""
    here = '''Strigidae, family
Bubo, genus, Strigidae
*Bubo flavipes, species, Bubo
Ketupa, genus, Strigidae
Ketupa flavipes, species, Ketupa'''
    judge = Says('Ketupa flavipes', 'Ululodes flavipes', older={'Bubo flavipes': 'Ululodes flavipes'})
    assert 'Bubo flavipes' in once_each(here, judge)[0]
    tree, also, went, *_ = once_each(here, judge, told={'Bubo flavipes': ('Ketupa flavipes', 'NCBI')})
    assert went == {'Bubo flavipes': 'Ketupa flavipes'} and also == {'Ketupa flavipes': ['Bubo flavipes']}


def test_a_name_of_several_species_that_are_all_here():
    judge = Says('Prunus amygdalus', 'Prunus avium', unclear=UNCLEAR)
    tree, also, went, *_ = once_each(ALMOND, judge)
    assert went == {'Prunus dulcis': 'Prunus amygdalus'} and also == {'Prunus amygdalus': ['Prunus dulcis'], 'Prunus avium': ['Prunus dulcis']}
    assert 'Prunus dulcis' in once_each(ALMOND.replace('Prunus avium', 'Prunus mahaleb'), judge)[0]             # one of them is not here
    assert 'Prunus dulcis' in once_each(ALMOND, judge, studies=['Prunus dulcis'])[0]
    assert 'Prunus dulcis' in once_each(ALMOND + '\nPrunus dulcis amara, subspecies, Prunus dulcis', judge)[0]
    # an older name can stand for one of them
    tree, also, went, *_ = once_each(ALMOND.replace('Prunus amygdalus', 'Amygdalus communis'), Says('Prunus avium', older={'Amygdalus communis': 'Prunus amygdalus'}, unclear=UNCLEAR))
    assert went == {'Prunus dulcis': 'Amygdalus communis'} and also['Amygdalus communis'] == ['Prunus amygdalus', 'Prunus dulcis']
    # but it does not go because of itself
    assert 'Prunus dulcis' in once_each(ALMOND.replace('Prunus amygdalus', 'Prunus padus'), judge, numbers={'Prunus dulcis': ['x:1']})[0]


DOGS = '''Canidae, family
Canis, genus, Canidae
*Canis lupus, species, Canis
*Canis lupus familiaris, subspecies, Canis lupus
*Canis lupus dingo, subspecies, Canis lupus
Canis dingo, species, Canis'''
DOG = Says('Canis lupus', 'Canis familiaris', older={'Canis dingo': 'Canis familiaris'}, lower={'Canis lupus familiaris': 'Canis familiaris', 'Canis lupus dingo': 'Canis familiaris'})


def test_an_older_name_goes_if_its_dna_is_in_another_species():
    """The dog is a part of the wolf for NCBI. "Canis familiaris" must lead to it, and not to the dingo."""
    tree, also, went, *_ = once_each(DOGS, DOG)
    assert went == {'Canis dingo': 'Canis lupus dingo'} and also == {'Canis lupus familiaris': ['Canis familiaris'], 'Canis lupus dingo': ['Canis dingo']}
    assert set(tree) == {'Canidae', 'Canis', 'Canis lupus', 'Canis lupus familiaris', 'Canis lupus dingo'}
    # DNA of its own, or a place from a study: it stays
    assert 'Canis dingo' in once_each(DOGS.replace('\nCanis dingo', '\n*Canis dingo'), DOG)[0] and 'Canis dingo' in once_each(DOGS, DOG, studies=['Canis dingo'])[0]
    # no part has the second word of the older name, but one has that of the accepted name
    only = '\n'.join(x for x in DOGS.splitlines() if 'lupus dingo' not in x)
    assert once_each(only, DOG)[1:3] == ({'Canis lupus familiaris': ['Canis familiaris', 'Canis dingo']}, {'Canis dingo': 'Canis lupus familiaris'})
    other = DOGS.replace('lupus familiaris', 'lupus albus').replace('lupus dingo', 'lupus niger')
    judge = Says('Canis lupus', 'Canis familiaris', older={'Canis dingo': 'Canis familiaris'}, lower={'Canis lupus albus': 'Canis familiaris', 'Canis lupus niger': 'Canis familiaris'})
    assert 'Canis dingo' in once_each(other, judge)[0]


ELMS = '''Ulmaceae, family
Ulmus, genus, Ulmaceae
*Ulmus changii, species, Ulmus
*Ulmus changii var. kunmingensis, varietas, Ulmus changii
Ulmus kunmingensis, species, Ulmus'''
ELM = Says('Ulmus changii', 'Ulmus kunmingensis', lower={'Ulmus changii kunmingensis': 'Ulmus kunmingensis'})


def test_a_species_that_is_also_here_as_a_part_of_another_one():
    tree, also, went, _, tax = once_each(ELMS, ELM)
    assert went == {'Ulmus changii var. kunmingensis': 'Ulmus kunmingensis'} and also == {'Ulmus kunmingensis': ['Ulmus changii var. kunmingensis']}
    assert tree == {'Ulmaceae': '', 'Ulmus': 'Ulmaceae', 'Ulmus changii': 'Ulmus', 'Ulmus kunmingensis': 'Ulmus'} and tax['Ulmus kunmingensis'][2]
    # NCBI has DNA of both, or the lists do not disagree, or the third word is another one: nothing changes
    assert not once_each(ELMS.replace('\nUlmus kun', '\n*Ulmus kun'), ELM)[2] and not once_each(ELMS.replace('*Ulmus changii var.', 'Ulmus changii var.'), ELM)[2]
    assert not once_each(ELMS, Says('Ulmus changii', 'Ulmus kunmingensis', lower={'Ulmus changii kunmingensis': 'Ulmus changii'}))[2]
    assert not once_each(ELMS.replace('\nUlmus kunmingensis', '\nUlmus minor'), Says('Ulmus changii', 'Ulmus minor', lower={'Ulmus changii kunmingensis': 'Ulmus minor'}))[2]


def test_the_place_of_a_part_that_a_study_has_placed():
    here = ELMS + '\nUlmus parvifolia, species, Ulmus\n*Ulmus kunmingensis LG5, no rank - terminal, Ulmus changii var. kunmingensis'
    near = 'Ulmus changii var. kunmingensis > Ulmus parvifolia'
    # a branch of its own, outside of any species: the species gets this place
    sect = here.replace('Ulmus parvifolia, species', 'Ulmus sect. Microptelea, section')
    tree, *_ = once_each(sect, ELM, near.replace('Ulmus parvifolia', 'Ulmus sect. Microptelea'), studies=['Ulmus changii var. kunmingensis'])
    assert tree['Ulmus kunmingensis'] == 'Ulmus sect. Microptelea' and tree['Ulmus kunmingensis LG5'] == 'Ulmus kunmingensis'
    # the same in a split without a name
    tree, *_ = once_each(sect, ELM, near.replace('Ulmus parvifolia', 'Ulmus sect. Microptelea'), studies=['Ulmus changii var. kunmingensis'], scattered=['Ulmus sect. Microptelea'])
    assert tree['Ulmus kunmingensis'] == '' and tree['Ulmus kunmingensis LG5'] == 'Ulmus kunmingensis'
    # inside another species, or not placed by a study: the species stays where it is, and gets what the part holds
    for studies in (['Ulmus changii var. kunmingensis'], []):
        tree, *_ = once_each(here, ELM, studies=studies)
        assert tree['Ulmus kunmingensis'] == 'Ulmus' and tree['Ulmus kunmingensis LG5'] == 'Ulmus kunmingensis'


def test_what_is_left_knows_that_there_is_dna():
    assert once_each(FROGS.replace('Scinax carnevallii, species', '*Scinax carnevallii, species'), OLOLYGON)[4]['Ololygon carnevallii'][2]
    assert not once_each(FROGS, OLOLYGON)[4]['Ololygon carnevallii'][2]


def test_what_was_listed_in_a_species_that_is_gone():
    """Crocus biflorus (2) is gone, and Crocus nubigena (4), which was listed as a subspecies of it, stands for it now."""
    tax = {o: (str(o), '', False, False, up) for o, up in {1: 0, 2: 1, 3: 2, 4: 3, 5: 2, 6: 1, 7: 6}.items()}
    adopt(tax, {2: 4, 6: 4})
    assert {o: x[4] for o, x in tax.items()} == {1: 0, 2: 1, 3: 4, 4: 1, 5: 4, 6: 1, 7: 4}
    adopt(tax, {7: 1_000_000_005})          # the one that stays is new from the Catalogue: Open Tree's list does not have it
    assert {o: x[4] for o, x in tax.items()} == {1: 0, 2: 1, 3: 4, 4: 1, 5: 4, 6: 1, 7: 4}


def test_what_is_the_name_of_a_species():
    assert is_species('Panthera leo', 'species') and is_species('Crocus autumnalis', 'subspecies') and is_species('Aglais io', 'no rank')
    assert not is_species('Panthera leo leo', 'subspecies') and not is_species('Anopheles group', 'no rank') and not is_species('Mastigoteuthis glaukopis-group', 'no rank')
    assert not is_species('Panthera', 'genus') and not is_species('RAD A', 'no rank - terminal')


@pytest.fixture
def ncbi(monkeypatch):
    names = [('1', 'Scinax ruber', 'scientific name'), ('1', 'Hyla rubra', 'synonym'), ('2', 'Ololygon rubra', 'scientific name'), ('3', 'Bufo marinus', 'scientific name'),
             ('3', 'Bufo marinus (Linnaeus, 1758)', 'authority'), ('4', 'Rhinella marina', 'scientific name'), ('4', 'Rhinella marina (Linnaeus, 1758)', 'authority'),
             ('5', 'Hyla marina', 'scientific name'), ('5', 'Hyla marina Cope, 1865', 'authority'),
             ('7', 'Rhinella minor', 'scientific name'), ('7', 'Rhinella minor (Linnaeus, 1758)', 'authority'),
             ('60', 'Bufo viridis', 'scientific name'), ('61', 'Bufotes viridis', 'scientific name'),
             ('8', 'Agaricus silvicola', 'scientific name'), ('8', 'Agaricus silvicola (Vittad.) Peck', 'authority'), ('9', 'Agaricus sylvicola', 'scientific name'),
             ('9', 'Agaricus sylvicola (Vittad.) Peck', 'authority'), ('10', 'Atta colombica', 'scientific name'), ('11', 'Atta columbica', 'scientific name'),
             ('12', 'Senecio bombycopholis', 'scientific name'), ('13', 'Pittocaulon bombycophole', 'scientific name'), ('14', 'Myrica nagi', 'scientific name'),
             ('15', 'Nageia nagi', 'scientific name'), ('16', 'Leptodactylus latrans', 'scientific name'), ('16', 'Leptodactylus ocellatus', 'synonym'),
             ('17', 'Osteopilus ocellatus', 'scientific name')]
    monkeypatch.setattr(once, 'ncbi_names', lambda: names)
    monkeypatch.setattr(once, 'ncbi_entries', lambda: lambda i: '6' if i in ('60', '61') else i)
    monkeypatch.setattr(once, 'authors_of', lambda names: {
        'Senecio bombycopholis': ['Bullock'], 'Pittocaulon bombycophole': ['(Bullock) H.Rob. & Brettell'], 'Myrica nagi': ['Thunb.'], 'Nageia nagi': ['(Thunb.) Kuntze'],
        'Leptodactylus ocellatus': ['(Linnaeus, 1758)'], 'Osteopilus ocellatus': ['(Linnaeus, 1758)']})
    return Dna({name for _, name, _ in names if name.count(' ') == 1})


def test_two_entries_of_ncbi_are_two_species(ncbi):
    assert ncbi.apart('Scinax ruber', 'Ololygon rubra') and not ncbi.apart('Scinax ruber', 'Hyla rubra')
    assert not ncbi.apart('Scinax ruber', 'Hyla unknown')
    assert not ncbi.apart('Bufo marinus', 'Rhinella marina')                # one species, by its second word and author: only the genus has changed
    assert ncbi.apart('Bufo marinus', 'Hyla marina')                        # another author
    assert ncbi.apart('Bufo marinus', 'Rhinella minor')                     # another second word
    assert not ncbi.apart('Bufo viridis', 'Bufotes viridis')                # two strains of one species
    assert not ncbi.apart('Agaricus silvicola', 'Agaricus sylvicola')       # two spellings
    assert not {spelling(x) for x in ('Hyla rubra', 'Leptodactylus ocellatus')} & ncbi.used and {spelling(x) for x in ('Scinax ruber', 'Bufo marinus')} <= ncbi.used


def test_one_species_that_ncbi_has_twice(ncbi):
    assert not ncbi.apart('Atta columbica', 'Atta colombica')               # in two spellings, see curated/two_spellings.csv
    assert not ncbi.apart('Senecio bombycopholis', 'Pittocaulon bombycophole')          # NCBI has no authors, but the Catalogue does
    assert ncbi.apart('Myrica nagi', 'Nageia nagi', akin=False)             # the DNA called "Myrica nagi" is from another plant than the conifer with this first name
    assert ncbi.apart('Leptodactylus ocellatus', 'Osteopilus ocellatus')    # NCBI says that the first name belongs to a third frog


def test_an_accepted_name_that_only_ncbi_knows():
    """The Catalogue has neither Parmelia punctulata nor Xanthoparmelia punctulata. NCBI says that the first is an older name of the second."""
    here = '''Lecanorales, order
Parmelia, genus, Lecanorales
Parmelia punctulata, species, Parmelia
Parmelia saxatilis, species, Parmelia
Xanthoparmelia, genus, Lecanorales
Xanthoparmelia punctulata, species, Xanthoparmelia'''
    tree, also, went, *_ = once_each(here, Says('Parmelia saxatilis', weak={'Parmelia punctulata': 'Xanthoparmelia punctulata'}))
    assert went == {'Parmelia punctulata': 'Xanthoparmelia punctulata'} and also == {'Xanthoparmelia punctulata': ['Parmelia punctulata']}
    assert tree['Xanthoparmelia punctulata'] == 'Xanthoparmelia'


def test_what_was_decided_by_hand_counts_more_than_ncbi():
    """NCBI has the name Scinax carnevallii for another frog as well."""
    two = [('Scinax carnevallii', 'Ololygon carnevallii')]
    assert once_each(FROGS, OLOLYGON, two=two)[2] == {}
    assert once_each(FROGS, OLOLYGON, two=two, told={'Scinax carnevallii': ('Ololygon carnevallii', 'by hand')})[2] == {'Scinax carnevallii': 'Ololygon carnevallii'}


WOODPECKER = '''Metazoa, kingdom
Amphibia, class, Metazoa
Dendrobates, genus, Amphibia
Dendrobates tinctorius, species, Dendrobates
Dendrobates spodocephalus, species, Dendrobates
Aves, class, Metazoa
Dendropicos, genus, Aves
Dendropicos spodocephalus, species, Dendropicos'''


def test_an_old_name_in_a_wrong_class():
    """Dendrobates was a genus of woodpeckers once. Open Tree put one of them among the frogs with this name."""
    judge = Says('Dendrobates tinctorius', 'Dendropicos spodocephalus', older={'Dendrobates spodocephalus': 'Dendropicos spodocephalus'})
    tree, also, went, *_ = once_each(WOODPECKER, judge)
    assert went == {'Dendrobates spodocephalus': 'Dendropicos spodocephalus'} and tree['Dendropicos spodocephalus'] == 'Dendropicos'
    # the same in two kingdoms: an animal and a plant can have one name, so nothing is joined
    plant = WOODPECKER.replace('Amphibia, class, Metazoa', 'Archaeplastida, kingdom\nAmphibia, class, Archaeplastida')
    assert once_each(plant, judge)[2] == {}


def test_the_table_of_two_spellings():
    rows = curated('two_spellings.csv')
    assert len({r['name'] for r in rows}) == len(rows) and not {r['name'] for r in rows} & {r['same_as'] for r in rows}
    for r in rows:
        a, b = (r[k].split(' ')[1] for k in ('name', 'same_as'))
        assert r['name'] == plain(r['name']) and r['same_as'] == plain(r['same_as'])
        assert SequenceMatcher(None, a, b).ratio() >= .6, r
