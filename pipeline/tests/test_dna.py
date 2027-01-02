"""The rules of step 13 on small examples: which page a genome belongs to, and which numbers can be trusted."""
import os
import re
import sys
from collections import namedtuple
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dna  # noqa: E402
import genomes  # noqa: E402
from points import plain  # noqa: E402

Point = namedtuple('Point', 'name rank up older also', defaults=('species', -1, (), ()))


def tree(*points):
    """A small tree. Every species is alive and in the same kingdom."""
    index = {}
    for i, p in enumerate(points):
        for names, which in (([p.name, *(name for name, rank in p.also if rank == 'species')], 0), (p.older, 1)):
            for name in names:
                index.setdefault(plain(name), (set(), set()))[which].add(i)
    return SimpleNamespace(name=[p.name for p in points], rank=[p.rank for p in points], up=[p.up for p in points], older=[p.older for p in points], also=[p.also for p in points],
                           gone=[0] * len(points), tips=[1] * len(points), count=len(points), index=lambda: index)


def entry(taxon, organism, species=None, **other):
    values = dict(id=f'GCA_{taxon:09}.1', reference=False, taxon=taxon, species=species or taxon, organism=organism, kind='', level='Scaffold', date='2020/01/01', pair='', notes=set(), copies=False,
                  letters=1_000_000_000, genes=0)
    return genomes.Entry(**{**values, **other})


def finder(t, *entries, numbered=(), other=(), newest=(), hand=(), ranks=()):
    """What NCBI knows, without its files. Returns the finder and the entries by NCBI's numbers."""
    f, shelf = object.__new__(genomes.Finder), {}
    for e in entries:
        shelf.setdefault(e.taxon, genomes.Shelf()).add(e)
        shelf[e.taxon].seen(e.date, e.letters)
    f.t, f.listed = t, {n: s.best[0].organism for n, s in shelf.items()}
    f.name = {e.species: '' for e in entries} | f.listed | dict(newest)
    f.numbered, f.other, f.now, f.apart, f.hand = dict(numbered), dict(other), {}, {}, dict(hand)
    f.parent, f.rank = {e.taxon: e.species for e in entries if e.taxon != e.species}, {e.species: 'species' for e in entries} | dict(ranks)
    f.known, f.inside, f.nearly = {}, {1: [(0, t.count)]}, {}
    return f, shelf


def page(t, f, shelf, name):
    """The organism in NCBI's list whose genome a page shows."""
    of, _ = genomes.belongs(t, f, shelf)
    g = genomes.choose(t, of, shelf, {}, {}).get(t.name.index(name))
    return g and g.entry.organism


def test_a_name_goes_before_a_number():
    """NCBI joined the numbers of two birds that have both been called striata."""
    t = tree(Point('Setophaga striata', older=('Muscicapa striata',)), Point('Muscicapa striata'))
    f, shelf = finder(t, entry(11, 'Setophaga striata'), entry(12, 'Muscicapa striata'), numbered={11: 0, 12: 0})
    assert page(t, f, shelf, 'Setophaga striata') == 'Setophaga striata'
    assert page(t, f, shelf, 'Muscicapa striata') == 'Muscicapa striata'
    assert f.apart == {12: ('Muscicapa striata', 1, 0)}              # written to the log, for a check by hand


def test_a_case_settled_by_hand_goes_before_everything():
    t = tree(Point('Agama hispida'), Point('Tropidurus hispidus', older=('Agama hispida',)))
    f, shelf = finder(t, entry(11, 'Agama hispida'), numbered={11: 0}, hand={11: 1})
    assert page(t, f, shelf, 'Tropidurus hispidus') == 'Agama hispida' and page(t, f, shelf, 'Agama hispida') is None
    f.hand = {11: None}
    assert genomes.belongs(t, f, shelf)[0] == {}


def test_a_number_counts_only_if_a_name_fits():
    t = tree(Point('Oryza sativa', older=('Oryza communis',)))
    f, shelf = finder(t, entry(11, 'Oryza nivara'), entry(12, 'Oryza glutinosa'), numbered={11: 0, 12: 0}, other={12: ['Oryza communis']})
    assert f.find(11) == (None, 'not found, the number leads to another species')
    assert f.find(12) == (0, 'number')


@pytest.mark.parametrize('name', ['Atacta sp. brasiliensisDHJ01', "Bergia sp. 'catenularis'", 'Felis cf. catus', 'Roseovarius halophilus (ex Wu et al. 2025)'])
def test_a_working_name_is_not_matched_by_other_names(name):
    t = tree(Point('Atacta brasiliensis'))
    assert finder(t, entry(11, name), other={11: ['Atacta brasiliensis']})[0].find(11) == (None, 'not found')
    assert finder(t, entry(11, 'Atacta fulva'), other={11: ['Atacta brasiliensis']})[0].find(11) == (0, "NCBI's other name")


def test_a_name_that_several_species_have_had():
    """The species that has kept its second word is the one. If none has, nobody knows, and then NCBI's other names would only lead to one of them by chance."""
    t = tree(Point('Halomonas antri', older=('Billgrantia antri',)), Point('Halomonas sulfidivorans', older=('Billgrantia antri',)),
             Point('Rhizoctonia praticola', older=('Rhizoctonia solani',)), Point('Thanatephorus cucumeris', older=('Rhizoctonia solani',)))
    f, _ = finder(t, entry(11, 'Billgrantia antri'), entry(12, 'Rhizoctonia solani'), other={12: ['Rhizoctonia praticola']})
    assert f.find(11) == (0, 'our former name')
    assert f.find(12) == (None, 'not found, several species have had its name')


def test_a_former_name_counts_although_the_number_leads_elsewhere():
    t = tree(Point('Paecilomyces tenuipes', older=('Cordyceps tenuipes',)), Point('Cordyceps polyarthra'), Point('Triangularia anserina'), Point('Podospora pauciseta'), Point('Candida vini'))
    f, _ = finder(t, entry(11, 'Cordyceps tenuipes'), entry(12, 'Podospora anserina'), entry(13, 'Kregervanrija fluxuum'), numbered={11: 1, 12: 3, 13: 1}, other={12: ['Triangularia anserina'], 13: ['Candida vini']})
    assert f.find(11) == (0, 'our former name')
    assert f.find(12) == (2, "NCBI's other name")                           # the species has kept its second word
    assert f.find(13) == (None, 'not found, the number leads to another species')


def test_two_old_names_can_meet():
    """NCBI and the tree both have a newer name for the bulbul, but not the same one. Both know that it was called Euptilotus."""
    t = tree(Point('Pycnonotus eutilotus', older=('Euptilotus eutilotus',)))
    f, _ = finder(t, entry(11, 'Microtarsus eutilotus'), other={11: ['Euptilotus eutilotus']})
    assert f.find(11) == (0, "NCBI's other name, our former name")


def test_an_other_name_does_not_count_if_another_species_has_it_today(tmp_path, monkeypatch):
    names = [(11, 'Fusarium clavum'), (12, 'Fusarium equiseti'), (13, 'Escherichia coli'), (14, 'Escherichia coli K-12'), (15, 'Agathis montana'), (16, 'Agathis montana')]
    (tmp_path / 'names.dmp').write_text(''.join(f'{n}\t|\t{name}\t|\t\t|\tscientific name\t|\n' for n, name in names))
    monkeypatch.setattr(genomes, 'raw', lambda *parts: str(tmp_path / parts[-1]))
    f, _ = finder(tree(), entry(11, 'Fusarium clavum'), entry(14, 'Escherichia coli K-12', species=13), entry(15, 'Agathis montana'),
                  other={11: ['Fusarium equiseti', 'Fusarium incarnatum'], 14: ['Escherichia coli'], 15: ['Agathis montana']})
    f.parent |= {15: 33090, 16: 33208}                                      # a tree and a wasp
    f.drop_taken()
    assert f.other == {11: ['Fusarium incarnatum'], 14: ['Escherichia coli'], 15: ['Agathis montana']}


def test_the_part_with_the_name_of_its_species_stays_with_it():
    """NCBI has Elbella carriae as another name of this butterfly's subspecies. On the tree it is another species."""
    t = tree(Point('Microceris viriditas'), Point('Elbella carriae'), Point('Canis lupus'), Point('Canis dingo'))
    f, shelf = finder(t, entry(12, 'Microceris viriditas viriditas', species=11), entry(22, 'Canis lupus dingo', species=21), newest={11: 'Microceris viriditas', 21: 'Canis lupus'},
                      other={12: ['Elbella carriae'], 22: ['Canis dingo']}, ranks={12: 'subspecies', 22: 'subspecies'})
    assert page(t, f, shelf, 'Microceris viriditas') == 'Microceris viriditas viriditas' and page(t, f, shelf, 'Elbella carriae') is None
    assert page(t, f, shelf, 'Canis dingo') == 'Canis lupus dingo' and page(t, f, shelf, 'Canis lupus') is None


def test_a_second_species_on_a_point_has_no_page():
    """The tree cannot tell the two threadfins apart. Its point is called after one of them."""
    t = tree(Point('Eleutheronema tridactylum', also=(('Eleutheronema tetradactylum', 'species'),)), Point('Plasmodium relictum B170', also=(('Plasmodium relictum', 'species'),)))
    f, _ = finder(t, entry(11, 'Eleutheronema tetradactylum'), entry(12, 'Plasmodium relictum'))
    assert f.find(11)[0] is None and f.find(12)[0] == 1


def test_a_split_species_shows_the_part_with_its_name():
    t = tree(Point('Carterocephalus palaemon', older=('Carterocephalus mandan',)))
    f, shelf = finder(t, entry(11, 'Carterocephalus mandan', reference=True, level='Chromosome', date='2018/01/01'), entry(12, 'Carterocephalus palaemon', date='2022/01/01'))
    assert page(t, f, shelf, 'Carterocephalus palaemon') == 'Carterocephalus palaemon'
    of, _ = genomes.belongs(t, f, shelf)
    assert genomes.choose(t, of, shelf, {}, {})[0].first == 2022            # the other one is another species for NCBI


def test_joined_species_keep_the_strains_with_their_name():
    t = tree(Point('Megamonas funiformis'), Point('Megamonas rupellensis'))
    f, shelf = finder(t, entry(11, 'Megamonas funiformis'), entry(12, 'Megamonas rupellensis DSM 19944', species=11), entry(13, 'Megamonas funiformis X 2', species=11), other={11: ['Megamonas rupellensis']}, ranks={12: 'strain'})
    assert page(t, f, shelf, 'Megamonas rupellensis') == 'Megamonas rupellensis DSM 19944'
    f.other = {}                                                            # NCBI has only moved this strain, because it was another species
    assert page(t, f, shelf, 'Megamonas rupellensis') is None


def test_a_subspecies_shows_its_own_genome_and_lends_it_to_its_species():
    t = tree(Point('Canis lupus'), Point('Canis lupus dingo', 'subspecies', 0))
    f, shelf = finder(t, entry(12, 'Canis lupus dingo', species=11), newest={11: 'Canis lupus'}, ranks={12: 'subspecies'})
    assert page(t, f, shelf, 'Canis lupus dingo') == page(t, f, shelf, 'Canis lupus') == 'Canis lupus dingo'


def test_the_first_year_leaves_out_pieces():
    shelf = genomes.Shelf()
    for date, letters in (('2010/05/01', 3_000_000), ('2019/01/01', 900_000_000), ('2024/01/01', 2_500_000_000)):
        shelf.add(entry(1, 'Thylacinus cynocephalus', date=date, letters=letters))
        shelf.seen(date, letters)
    t = tree(Point('Thylacinus cynocephalus'))
    assert genomes.choose(t, {0: [(0, 1)]}, {1: shelf}, {}, {})[0].first == 2019


def test_a_strain_can_have_been_the_first_of_its_species():
    """For NCBI, both are parts of Mycobacterium tuberculosis. On the tree, the strain is a part of the other one."""
    t = tree(Point('Mycobacterium tuberculosis variant bovis'), Point('Mycobacterium tuberculosis variant bovis AF2122/97', 'strain or sample', 0))
    f, shelf = finder(t, entry(12, t.name[0], species=11, date='2014/01/01'), entry(13, t.name[1], species=11, date='2003/01/01'))
    of, _ = genomes.belongs(t, f, shelf)
    assert [genomes.choose(t, of, shelf, {}, {})[i].first for i in (0, 1)] == [2003, 2003]
    shelf[13].best[0] = shelf[13].best[0]._replace(species=14)              # for NCBI it is now another species
    assert genomes.choose(t, of, shelf, {}, {})[0].first == 2014


def test_brackets_around_a_genus_make_no_other_name():
    """NCBI marks the genus like this as long as the species waits for its right one."""
    t = tree(Point('Clostridium scindens'))
    assert dna.which(t, 0, entry(1, '[Clostridium] scindens ATCC 35704'), True, {}) == ('', 'strain ATCC 35704')
    assert dna.which(t, 0, entry(2, '[Clostridium] nexile'), True, {}) == ('[Clostridium] nexile', '')
    assert finder(t, entry(3, '[Clostridium] scindens'))[0].calls(3, 'Clostridium scindens') == 0


def test_a_strain_with_a_wrong_name_does_not_count_for_the_species():
    """NCBI puts the whole name in brackets, because the strain is something else."""
    t = tree(Point('Limnothrix rosea'), Point('Limnothrix rosea IAM M-220', 'strain or sample', 0))
    f, shelf = finder(t, entry(11, '[Limnothrix rosea] IAM M-220'), numbered={11: 1})
    assert page(t, f, shelf, 'Limnothrix rosea') is None
    assert page(t, f, shelf, 'Limnothrix rosea IAM M-220') == '[Limnothrix rosea] IAM M-220'


def test_one_copy_of_each_chromosome_goes_before_two():
    a, b = entry(1, 'A b', reference=True, copies=True), entry(1, 'A b', level='Contig')
    assert genomes.quality(b) > genomes.quality(a)
    assert genomes.quality(entry(1, 'A b', reference=True, level='Contig')) > genomes.quality(entry(1, 'A b', level='Complete Genome'))


def test_the_number_of_genes_names_its_entry_if_the_shown_one_does_not_have_it():
    first = entry(1, 'A b', pair='GCF_000000001.1')
    newer, count = first._replace(id='GCA_000000001.2', pair='na'), lambda e: dna.gene_count(genomes.Genome(e, 10 ** 9, 20000, 'GCF_000000001.1', 2020))
    assert (count(first), count(newer)) == ('20000', '20000;GCF_000000001.1')


@pytest.mark.parametrize('names, found', [
    (['1', '2', '3', 'X', 'Y'], (3, 1, 1)),
    (['1', '2', 'Z', 'W'], (2, 1, 1)),
    (['2L', '2R', '3L', '3R', '4', 'X', 'Y'], (3, 1, 1)),               # the two arms of one chromosome, as in the fruit fly
    (['1', '2', 'B1', 'X'], (2, 1, 0)),                                 # extra chromosomes that only some animals have
    (['A1', 'B1', 'B2', 'X'], (3, 1, 0)),                               # but these are the ordinary ones of the cat
    (['1', '2', 'X1', 'X2', 'X3', 'Y1', 'Y2'], (2, 3, 2)),
])
def test_chromosomes_by_their_names(names, found):
    assert dna.pairs(names) == found


@pytest.mark.parametrize('count, chromosomes, right', [
    (46, (22, 1, 1), True), (48, (22, 1, 1), False),
    (38, (18, 1, 0), True), (37, (18, 1, 0), True),                     # 37: males without a Y
    (36, (18, 0, 0), True), (0, (0, 0, 0), False),
])
def test_a_count_has_to_fit_the_genome(count, chromosomes, right):
    assert dna.fits(count, *chromosomes) is right


# ---- extinct species, from papers ----------------------------------------------------------------------------------------------

READ = {'Genome': {'Read', 'Read with gaps'},
        'DNA read': {'From its mitochondria', 'Pieces from its mitochondria', 'A piece from its mitochondria', 'From its chloroplasts', 'Three short pieces', 'A few short pieces', 'One gene', 'Two genes', 'Three pieces of genes', 'About 500 pieces of genes',
                     'More than 1,000 genes', 'Thousands of genes', 'Small parts of the genome'}}
MORE = {'Read from', 'The first half', 'Another genome', 'More genomes', 'Best genome', 'Oldest', 'Early ones', 'Relatives', 'Likeness', 'Mixture', 'One species?', 'Numbers', 'The end', 'The last two', 'Cloned', 'Islands', 'After the ice', 'Warm times', 'Today',
        'Still alive', 'Found again?', 'Museums', 'Home', 'In the soil', 'Feathers', 'Beaks', 'Skin', 'Sight', 'Food', 'Hunting', 'Poison', 'Disease', 'Long life', 'First hybrid', 'Chromosomes', 'RNA', 'Gaps'}


def test_every_row_about_an_extinct_species_keeps_the_rules():
    """The rules are in README.md. The same thing has the same name on every page."""
    papers, pages, before, wrong = {r['doi'] for r in dna.curated('dna_papers.csv')}, {}, None, []
    for r in dna.curated('extinct_dna.csv'):
        name, label, lead, text = (r[key] for key in ('organism', 'label', 'lead', 'text'))
        if name in pages and name != before:
            wrong.append((name, 'is in two places of the table'))
        rows, before = pages.setdefault(name, []), name
        if label in rows or label in READ and rows:
            wrong.append((name, label, 'is there twice or is not the first row'))
        rows.append(label)
        if label not in READ and label not in MORE or (lead not in READ[label] if label in READ else lead):
            wrong.append((name, label, lead))
        if r['doi'] not in papers:
            wrong.append((name, label, 'has no paper in dna_papers.csv'))
        if not re.fullmatch(r'[A-Z].*\.', text) or re.search(r'''['"\t—–]|  | [.,]|percent''', text) or text.count('*') % 2 or None in r or None in r.values():
            wrong.append((name, label, text))
    assert wrong == []
    assert len(pages) > 140


def test_every_paper_is_used():
    used = {r['doi'] for name in ('genome_sizes.csv', 'first_genomes.csv', 'extinct_dna.csv') for r in dna.curated(name)}
    papers = [r['doi'] for r in dna.curated('dna_papers.csv')]
    assert sorted(papers) == sorted(used)


def test_a_genus_can_be_the_organism():
    """The smaller elephant bird is on the tree as a genus. Two genera with one name could be mixed up, and a genus with species has no page."""
    t = tree(Point('Mullerornis', 'genus'), Point('Oenanthe', 'genus'), Point('Oenanthe', 'genus'), Point('Aepyornis', 'genus'), Point('Aepyornis maximus', up=3))
    t.tip, t.find = [True, True, True, False, True], lambda name, inside: (t.name.index(name) if name in t.name else None, '')
    assert [dna.organism(t, name) for name in ('Mullerornis', 'Oenanthe', 'Aepyornis', 'Aepyornis maximus', 'Raphus')] == [0, None, None, 4, None]


def test_rows_from_papers_keep_their_order(monkeypatch):
    t, said = tree(Point('Raphus cucullatus')), []
    t.gone, t.find = [1], lambda name, inside: (0 if name.startswith('Raphus') else None, '')
    rows = [dict(organism=name, label=label, lead=lead, text=text, doi='10.1/a') for name, label, lead, text in (
        ('Raphus cucullatus', 'DNA read', 'One gene', 'It was read; from a bone.'), ('Raphus cucullatus', 'Relatives', '', 'It was a pigeon.'), ('Nemo nullus', 'DNA read', 'One gene', 'It is not here.'))]
    monkeypatch.setattr(dna, 'curated', lambda name: rows)
    monkeypatch.setattr(dna, 'log', lambda *x: said.append(x))
    facts = {0: {}}
    dna.extinct(t, facts)
    assert facts == {0: {'told1': ('J', 'DNA read;10.1/a;One gene;It was read; from a bone.'), 'told2': ('J', 'Relatives;10.1/a;;It was a pigeon.')}}
    assert said == [('extinct_dna.csv: not on the tree:', ['Nemo nullus']), ('extinct_dna.csv: 1 organisms. To look at:', [])]

    rows[0]['label'], t.gone, facts = 'Genome', [0], {0: {'entry': ('G', 'GCA_1.1')}}
    dna.extinct(t, facts)
    assert [why.split(',')[0] for _, why in said[-1][1]] == ['is not extinct on this tree', 'has a genome in the list now']

    rows[1]['text'], t.gone = 'It was a pigeon. This tree still shows it with the vultures.', [1]
    dna.extinct(t, {0: {}})
    assert said[-1][1] == [('Raphus cucullatus', 'has a sentence about its place on this tree')]
