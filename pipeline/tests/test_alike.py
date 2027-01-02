"""The rules of how alike genes are (step 14) on small examples: how genes are counted, and which numbers reach the website. And the tables in ensembl/ and curated/ themselves."""
import gzip
import json
import os
import re
import shutil
import struct
import subprocess
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import alike  # noqa: E402
import count_genes  # noqa: E402
from common import HERE, curated  # noqa: E402
from test_dna import Point, entry, finder, tree  # noqa: E402


# ---- counting genes -------------------------------------------------------------------------------------------------------

def line(a, x, of_a, kind, b, y, of_b):
    """One pair of genes in Ensembl's form: gene x of genome a, and gene y of genome b."""
    return '\t'.join(map(str, (x, x + '.p', a, of_a, kind, y, y + '.p', b, of_b, 'NULL', 'NULL', 100, 100, 1, 1)))


@pytest.mark.skipif(not shutil.which('gcc'), reason='needs a C compiler')
@pytest.mark.parametrize('more, once, middle', [([], 3, 80.0), ([line('dog', 'd6', 70.5, 'ortholog_one2one', 'cat', 'c6', 20)], 4, 75.25)])
def test_genes_are_counted(tmp_path, monkeypatch, more, once, middle):
    """The middle one of the genes that both have exactly once, by the higher of the two percentages. A gene with a counterpart counts once, however many counterparts it has."""
    lines = ['gene_stable_id\tprotein_stable_id\tspecies\tidentity\thomology_type\thomology_gene_stable_id\thomology_protein_stable_id\thomology_species\thomology_identity\tdn\tds\tgoc_score\twga_coverage\tis_high_confidence\thomology_id',
             line('cat', 'c1', 90, 'ortholog_one2one', 'dog', 'd1', 95),
             line('cat', 'c2', 80, 'ortholog_one2one', 'dog', 'd2', 70),
             line('dog', 'd3', 60, 'ortholog_one2one', 'cat', 'c3', 61),            # the other way round
             line('cat', 'c4', 99, 'ortholog_one2many', 'dog', 'd4', 99),
             line('cat', 'c4', 98, 'ortholog_one2many', 'dog', 'd5', 98),
             line('cat', 'c7', 50, 'within_species_paralog', 'cat', 'c8', 50),
             line('cat', 'c9', 50, 'gene_split', 'dog', 'd9', 50),
             line('cat', 'c1', 30, 'ortholog_many2many', 'eel', 'e1', 30), *more]
    os.makedirs(tmp_path / 'ensembl')
    with gzip.open(tmp_path / 'ensembl' / 'vertebrates.tsv.gz', 'wt') as f:
        f.write('\n'.join(lines) + '\n')
    subprocess.run(['gcc', '-O2', '-Wall', '-Werror', '-o', tmp_path / 'count_genes', os.path.join(HERE, 'count_genes.c')], check=True)
    for name, value in (('RAW', str(tmp_path)), ('WORK', str(tmp_path)), ('large', lambda url, path: None)):
        monkeypatch.setattr(count_genes, name, value)
    assert count_genes.count('vertebrates') == {('cat', 'dog'): (once, middle, 4 + len(more), 5 + len(more)), ('cat', 'eel'): (0, 0, 1, 1)}


def test_the_parts_of_a_genome_are_added_up(monkeypatch):
    """Ensembl compares the three sets of chromosomes of wheat one by one. Genes that are in several of its comparisons count once."""
    tables = {'genome_db': [['1', '4565', 'wheat'], ['2', '4565', 'wheat'], ['3', '4530', 'rice']],
              'method_link_species_set': [['7', '401', '70', 'default protein-trees'], ['8', '401', '80', 'strains protein-trees']],
              'species_tree_root': [['70', '7'], ['80', '8']],
              'species_tree_node': [[node, '', root, '', '', '', '', genome] for node, root, genome in (('a', '70', '1'), ('b', '70', '2'), ('c', '70', '3'), ('d', '80', '3'), ('e', '70', '\\N'))],
              'species_tree_node_attr': [[node, *[''] * 6, genes] for node, genes in (('a', '100'), ('b', '120'), ('c', '90'), ('d', '5'), ('e', '7'))]}
    monkeypatch.setattr(count_genes, 'rows', lambda part, table: tables[table])
    assert count_genes.sizes('plants') == {'wheat': 220, 'rice': 90}


# ---- choosing numbers ------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize('name, once, a_with, b_with, enough', [
    ('vertebrates', 99, 120, 110, False), ('vertebrates', 100, 120, 110, True),                 # the middle one of fewer than 100 genes says little
    ('vertebrates', 4000, 10000, 15000, True), ('vertebrates', 3999, 10000, 15000, False),      # after a whole genome was doubled, few genes are there once
    ('plants', 2000, 10000, 15000, True), ('plants', 1999, 10000, 15000, False),
    ('life', 100, 5000, 5000, True), ('life', 99, 100, 100, False),
])
def test_which_numbers_say_something(name, once, a_with, b_with, enough):
    assert alike.says(name, once, a_with, b_with) is enough


def test_of_two_genomes_of_an_organism_the_one_with_its_name():
    t = tree(Point('Sus scrofa'), Point('Mus musculus'), Point('Bos taurus'))
    rows = {1: {'name': 'sus_scrofa_duroc'}, 2: {'name': 'sus_scrofa'}, 3: {'name': 'mus_musculus'}, 4: {'name': 'bos_taurus_a'}, 5: {'name': 'bos_taurus_b'}}
    at = {1: 0, 2: 0, 3: 1, 4: 2, 5: 2}
    pairs = {(1, 3): (900, 90, 999, 999), (2, 3): (800, 90, 850, 850), (3, 4): (800, 90, 850, 800), (3, 5): (800, 90, 850, 801)}
    assert alike.one_each(t, rows, at, pairs) == {0: 2, 1: 3, 2: 5}          # without such a name, the one that shares the most genes with others


def test_the_number_of_a_pair_comes_from_one_set():
    """The same two can differ by up to two points between two sets, so a trace never mixes them."""
    rows = {g: {'vertebrates': 10000, 'life': 20000} for g in (1, 2, 3)}
    masks = {10: 0b10000001, 20: 0b10000001, 30: 0b10000000}                # bit 0: vertebrates, bit 7: the set of all life
    pairs = {(1, 2): (5000, 88.5, 8000, 9000), (3, 1): (700, 29.49, 6000, 5000), (2, 3): (600, 33.3, 4000, 1000)}
    mine, points = {10: 1, 20: 2, 30: 3}, [10, 20, 30]
    assert alike.compare('vertebrates', points[:2], mine, masks, pairs, rows) == {(0, 1): (89, 5000, .8, .9)}
    assert alike.compare('life', points, mine, masks, pairs, rows) == {(0, 2): (29, 700, .25, .3), (1, 2): (33, 600, .2, .05)}              # the two vertebrates are not in here again


# ---- what the website gets -------------------------------------------------------------------------------------------------

LONG = 'escherichia_coli_str_k_12_substr_mg1655_gca_000005845'
MEMBERS = [     # Ensembl's name, NCBI's number, NCBI's name, in the vertebrates, in the set of all life
    ('homo_sapiens', 21, 'Homo sapiens', True, True), ('pan_troglodytes', 22, 'Pan troglodytes', True, False), ('mus_musculus', 23, 'Mus musculus', True, False),
    ('rattus_norvegicus', 24, 'Rattus norvegicus', True, False), ('canis_lupus_familiaris', 25, 'Canis lupus familiaris', True, False), ('gallus_gallus', 26, 'Gallus gallus', True, False),
    ('danio_rerio', 27, 'Danio rerio', True, False), ('drosophila_melanogaster', 28, 'Drosophila melanogaster', True, True), (LONG, 29, 'Escherichia coli str. K-12 substr. MG1655', False, True),
    ('sorex_araneus', 30, 'Sorex araneus', True, False), ('aspergillus_oryzae', 31, 'Aspergillus oryzae RIB40', False, True), ('nowhere', 32, 'Nowhere near', False, True),
    ('toxoplasma_gondii_me49', 33, 'Toxoplasma gondii ME49', False, True)]
POINTS = [Point('Homo sapiens'), Point('Pan troglodytes'), Point('Mus musculus'), Point('Rattus norvegicus'), Point('Canis lupus'), Point('Canis lupus familiaris', 'subspecies', 4), Point('Gallus gallus'),
          Point('Danio rerio'), Point('Drosophila melanogaster'), Point('Escherichia coli'), Point('Escherichia coli str. K-12 substr. MG1655', 'strain or sample', 9), Point('Sorex araneus'),
          Point('Aspergillus flavus'), Point('Aspergillus oryzae RIB40', 'strain or sample', 12), Point('Toxoplasma gondii ME49', 'strain or sample'), Point('Toxoplasma gondii')]
EVERYDAY = {'Homo sapiens': 'Human', 'Canis lupus': 'Wolf', 'Canis lupus familiaris': 'Dog', 'Aspergillus flavus': 'Yellow mold', 'Escherichia coli': 'Escherichia coli type a'}
WITH_PEOPLE = {'pan_troglodytes': 99.29, 'mus_musculus': 87.74, 'rattus_norvegicus': 86.8, 'canis_lupus_familiaris': 89.8, 'gallus_gallus': 72.6, 'danio_rerio': 60.8, 'sorex_araneus': 75, 'drosophila_melanogaster': 99}


@pytest.fixture
def build(tmp_path, monkeypatch):
    """Runs the whole step on a few organisms. Returns the two files that the website loads."""
    def run(with_people=WITH_PEOPLE, left_out=('sorex_araneus',)):
        os.makedirs(tmp_path / 'pairs', exist_ok=True)
        number = {name: i for i, (name, *_) in enumerate(MEMBERS, 1)}
        with open(tmp_path / 'genomes.csv', 'w') as f:
            f.write('id,name,assembly,number,organism,parts,' + ','.join(alike.SETS) + '\n')
            f.writelines(f'{number[name]},{name},x,{n},{organism},{3 if name == "danio_rerio" else ""},{10000 if near else ""},,,,,,,{20000 if far else ""}\n' for name, n, organism, near, far in MEMBERS)
        pairs = dict.fromkeys(alike.SETS, '') | {
            'vertebrates': ''.join(f'1,{number[name]},9000,{middle},9500,9600\n' for name, middle in with_people.items()),
            'life': ''.join(f'{number[a]},{number[b]},{once},{middle},3000,500\n' for a, b, once, middle in (
                ('homo_sapiens', 'drosophila_melanogaster', 2000, 39.2), ('homo_sapiens', LONG, 319, 29.4), ('drosophila_melanogaster', LONG, 99, 30), ('homo_sapiens', 'aspergillus_oryzae', 300, 44.6)))}
        for name, text in pairs.items():
            with gzip.open(tmp_path / 'pairs' / f'{name}.csv.gz', 'wt') as f:
                f.write('a,b,once,middle,a_with,b_with\n' + text)
        (tmp_path / 'meta.json').write_text('{"version": "abc"}')
        paper = {'doi': '10.1/x', 'by': 'Somebody 2005', 'title': 'A genome', 'journal': 'Journal 1:2'}
        tables = {'ensembl_left_out.csv': [{'genome': name} for name in left_out], 'whole_dna.csv': [{'a': 'Homo sapiens', 'b': other, 'same': '98.8', **paper} for other in ('Pan troglodytes', 'Gone away')]}
        for name, value in (('TABLES', str(tmp_path)), ('OUT', str(tmp_path)), ('curated', tables.__getitem__)):
            monkeypatch.setattr(alike, name, value)
        t = tree(*POINTS)
        t.number, t.fame, t.common = [10 * i for i in range(t.count)], [i for i in range(t.count)], [EVERYDAY.get(name, '') for name in t.name]
        t.last = [10 * max(k for k in range(t.count) if k == i or t.up[k] == i) for i in range(t.count)]
        t.find = lambda name, inside: (t.name.index(name), 'now') if name in t.name else (None, 'none')
        whole = {25: 35, 29: 39, 31: 41, 33: 43}                            # a breed and three strains, and their species
        names = {35: 'Canis lupus', 39: 'Escherichia coli', 41: 'Aspergillus oryzae', 43: 'Toxoplasma gondii'}
        f, _ = finder(t, *(entry(n, organism, species=whole.get(n)) for _, n, organism, *_ in MEMBERS), newest=names, ranks={n: 'species' for n in names} | {25: 'subspecies'} | dict.fromkeys((29, 31, 33), 'strain'))
        alike.build(t, f)
        with open(tmp_path / 'alike.json', encoding='utf8') as f:
            about = json.load(f)
        return about, {i: read(tmp_path / 'alike' / f'{i}.bin', sum(row[4] >> i & 1 for row in about['genomes']), about['low']) for i in range(len(alike.SETS))}
    return run


def read(path, count, low):
    """The numbers of one set, as the website reads them: place of one and of the other organism -> (percent, genes, shares in percent)."""
    with gzip.open(path) as f:
        data = f.read()
    sizes = struct.unpack_from('<3I', data)
    assert len(data) == 12 + sum(sizes)
    parts, at = [], 12
    for size in sizes:
        parts.append(data[at:at + size])
        at += size
    percent, genes, shares = parts
    assert len(percent) == count * (count - 1) // 2
    out, k, g, s = {}, 0, 0, 0
    for x in range(count):
        for y in range(x + 1, count):
            if percent[k]:
                value = shift = 0
                while True:
                    value |= (genes[g] & 127) << shift
                    shift += 7
                    g += 1
                    if genes[g - 1] < 128:
                        break
                here = ()
                if percent[k] < low:
                    here, s = tuple(shares[s:s + 2]), s + 2
                out[x, y] = (percent[k], value, *here)
            k += 1
    assert (g, s) == (len(genes), len(shares))
    return out


def test_the_whole_step(build):
    about, numbers = build()
    names = [row[1] for row in about['genomes']]
    assert about['version'] == 'abc' and about['people'] == 0
    # Left out: the shrew, which the table names, and the organism that is not on the tree.
    assert names == ['Human', 'Pan troglodytes', 'Mus musculus', 'Rattus norvegicus', 'Dog', 'Gallus gallus', 'Danio rerio', 'Drosophila melanogaster', 'Escherichia coli', 'Aspergillus oryzae', 'Toxoplasma gondii']
    # A fly is only there to find the oldest genes of vertebrates. Its numbers come from the set of all life. Only the fish is compared in parts here.
    assert [row[4:] for row in about['genomes']] == [[0b10000001], [1], [1], [1], [1], [1], [1, 3], [0b10000000], [0b10000000], [0b10000000], [0b10000000]]
    assert numbers[0] == {(0, 1): (99, 9000), (0, 2): (88, 9000), (0, 3): (87, 9000), (0, 4): (90, 9000), (0, 5): (73, 9000), (0, 6): (61, 9000)}
    assert numbers[7] == {(0, 1): (39, 2000, 15, 3), (0, 2): (29, 319, 15, 3), (0, 3): (45, 300)}
    assert all(numbers[i] == {} for i in range(1, 7))
    assert about['scale'] == [['Bacteria', 29, 100], ['Fruit fly', 39, 80], ['Zebrafish', 61, 70], ['Chicken', 73, 60], ['Mouse', 88, 20], ['Chimp', 99, 10]]
    assert (about['closer'], about['further']) == (87, 90)
    assert about['whole'] == [[0, 10, 98.8, '10.1/x']] and about['papers'] == {'10.1/x': ['Somebody 2005', 'A genome', 'Journal 1:2']}


def test_names_of_what_was_compared(build):
    about, _ = build()
    row = {row[0]: row for row in about['genomes']}
    assert row[50][1:3] == ['Dog', 0]                                       # a breed with an everyday name of its own
    assert row[100][1:3] == ['Escherichia coli', 1]                         # a strain goes by its species. "Escherichia coli type a" is no everyday name
    assert row[130][1:4] == ['Aspergillus oryzae', 1, 13]                   # on the tree it is in another species, whose name would be wrong
    assert row[100][3] == 10 and row[0][3] == 0                             # how well known: the strain or its species
    # The tree has this strain in another place than its species. So its name comes from NCBI, and the page of the species is told where its strain is.
    assert row[140][1:4] == ['Toxoplasma gondii', 1, 15] and about['away'] == [[150, 140]]


def test_the_website_says_that_the_dog_is_more_alike(build):
    with pytest.raises(ValueError, match='dog is more alike'):
        build(WITH_PEOPLE | {'rattus_norvegicus': 90.1})


# ---- the tables themselves --------------------------------------------------------------------------------------------------

def test_the_tables_fit_together():
    rows = alike.table('genomes.csv')
    for name in alike.SETS:
        pairs = alike.read(name)
        genes = {g: int(row[name]) for g, row in rows.items() if row[name]}
        assert {g for two in pairs for g in two} == set(genes)
        for (a, b), (once, middle, a_with, b_with) in pairs.items():
            most = min(a_with * (int(rows[b]['parts'] or 0) + 1), b_with * (int(rows[a]['parts'] or 0) + 1))            # a gene can be in one pair for each part of the other genome, and one more for what is on no chromosome
            assert a < b and 0 <= once <= most and a_with <= genes[a] and b_with <= genes[b] and 0 <= middle <= 100, (name, rows[a]['name'], rows[b]['name'])
    # The set that compares a genome in parts is its only one, so the website can say it of all its numbers.
    assert all(sum(1 for name in alike.SETS if row[name]) == 1 and 2 <= int(row['parts']) <= 4 for row in rows.values() if row['parts'])


def test_every_genome_that_the_code_or_a_table_names_is_there():
    rows = alike.table('genomes.csv').values()
    here = {row['name'] for row in rows}
    assert len(here) == len(rows)
    left = [row['genome'] for row in curated('ensembl_left_out.csv')]
    assert len(set(left)) == len(left) and set(left) <= here
    named = {alike.PEOPLE, alike.CLOSER, alike.FURTHER, *(name for _, name in alike.SCALE)}
    assert named <= here - set(left)
    for name, outsiders in alike.OUTSIDERS.items():
        assert outsiders <= {row['name'] for row in rows if row[name]}


def test_numbers_for_the_whole_dna_are_what_the_papers_say():
    for row in curated('whole_dna.csv'):
        said = [float(x) for x in re.findall(r'(\d+(?:\.\d+)?)%', row['says'])]
        assert float(row['same']) in {round(y, 1) for x in said for y in (x, 100 - x)}, row
        assert all(row[x] for x in ('doi', 'by', 'title', 'journal'))
