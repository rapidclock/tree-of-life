"""Counts the genes that two kinds of organisms share, and how alike these are, from Ensembl's comparison of genes. Writes the tables in ensembl/, which alike.py needs.

This was done once, for Ensembl 116 and Ensembl Genomes 63, and a new tree does not need it again. To check the tables, or for another release:

    python fetch.py genomes       # NCBI's names
    python count_genes.py         # 31 GB of downloads, then ten minutes. Needs curl and gcc

Ensembl compares the genes of many genomes, in sets such as vertebrates or plants. It draws the family tree of every gene and finds out which genes of two species come
from one gene of their last common ancestor (https://jun2026.archive.ensembl.org/info/genome/compara/homology_method.html). Its files have a line for every two such genes, with the
share of their proteins that is the same. count_genes.c reads them. The tables hold, for every two genomes of a set, only what the website can need:

- ensembl/genomes.csv: the genomes, with NCBI's number, and how many genes each of them has in each set
- ensembl/pairs/SET.csv.gz: two genomes, how many pairs of genes both have exactly once, how alike the middle one of these pairs is in percent, and how many genes of each have
  any counterpart in the other

Ensembl compares the sets of chromosomes of wheat and a few other plants one by one, as if each were a genome of its own. In the tables they are one genome. "parts" says how many
sets these are, and a gene of a relative can then be in so many pairs.
"""
import csv
import gzip
import os
import subprocess
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

from common import HERE, RAW, WORK, log, raw
from fetch import get

RELEASE, GENOMES = 116, 63                  # of Ensembl, and of Ensembl Genomes, which holds everything but vertebrates
FTP = {'vertebrates': f'https://ftp.ensembl.org/pub/release-{RELEASE}/', '': f'https://ftp.ensemblgenomes.ebi.ac.uk/pub/release-{GENOMES}/'}
# our name of a set -> the part of Ensembl that it is in, and Ensembl's name for it
SETS = {'vertebrates': ('vertebrates', 'default'), 'insects': ('metazoa', 'insects'), 'protostomes': ('metazoa', 'protostomes'), 'plants': ('plants', 'default'), 'fungi': ('fungi', 'default'),
        'protists': ('protists', 'default'), 'animals': ('metazoa', 'default'), 'life': ('pan_ensembl', 'default')}
TABLES = ('genome_db', 'method_link_species_set', 'method_link_species_set_tag', 'species_set', 'species_tree_node', 'species_tree_node_attr', 'species_tree_root')
ORTHOLOGUES = '201'                         # Ensembl's number for this kind of comparison
MOST = 640                                  # genomes in one set
PIECE = 100_000_000


# ---- downloads -----------------------------------------------------------------------------------------------------------

def address(part, kind):
    """The folder of a part of Ensembl, for its lists of genes or for its tables."""
    base = FTP.get(part, FTP[''] + part + '/')
    database = {'vertebrates': f'ensembl_compara_{RELEASE}', 'pan_ensembl': f'ensembl_compara_pan_homology_{GENOMES}_{RELEASE}'}.get(part, f'ensembl_compara_{part}_{GENOMES}_{RELEASE}')
    return base + ('tsv/ensembl-compara/homologies/' if kind == 'genes' else f'mysql/{database}/')


def curl(*words):
    return subprocess.run(['curl', '-sS', '-f', '--connect-timeout', '30', *words], capture_output=True, text=True)


def piece(url, path, first, last):
    """A part of a large file. If a server is slow it is asked again, because another one that answers then is often faster."""
    for turn in range(12):
        if os.path.exists(path) and os.path.getsize(path) == last - first + 1:
            return
        least, seconds = ('1500000', '15') if turn < 8 else ('50000', '60')
        if curl('-r', f'{first}-{last}', '--speed-limit', least, '--speed-time', seconds, '-o', path, url).returncode:
            time.sleep(2 + 2 * turn)
    sys.exit(f'Could not download {url}')


def large(url, path):
    """Downloads a large file in pieces, four at a time, and compares it with Ensembl's checksum."""
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    folder, name = url.rsplit('/', 1)
    size = int(next(line.split(':')[1] for line in curl('-I', url).stdout.splitlines() if line.lower().startswith('content-length')))
    right = next(line.split()[0] for line in curl('--retry', '5', folder + '/MD5SUM').stdout.splitlines() if line.split()[1:] == [name])
    parts = [(f'{path}.{first:012d}', first, min(size, first + PIECE) - 1) for first in range(0, size, PIECE)]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda part: piece(url, *part), parts))
    with open(path + '.part', 'wb') as whole:
        for part, _, _ in parts:
            with open(part, 'rb') as f:
                whole.write(f.read())
            os.remove(part)
    if subprocess.run(['md5sum', path + '.part'], capture_output=True, text=True).stdout.split()[0] != right:
        sys.exit(f'{path} is damaged')
    os.rename(path + '.part', path)
    log(os.path.relpath(path, RAW), size)


def rows(part, table):
    """A table of one of Ensembl's databases."""
    path = os.path.join(RAW, 'ensembl', part, table + '.txt.gz')
    get(address(part, 'tables') + table + '.txt.gz', path)
    with gzip.open(path, 'rt', encoding='utf8') as f:
        return [line.rstrip('\n').split('\t') for line in f]


# ---- counting ------------------------------------------------------------------------------------------------------------

def count(name):
    """Two genomes -> what count_genes.c says about them."""
    part, theirs = SETS[name]
    path, program = os.path.join(RAW, 'ensembl', name + '.tsv.gz'), os.path.join(WORK, 'count_genes')
    large(address(part, 'genes') + f'Compara.{RELEASE}.protein_{theirs}.homologies.tsv.gz', path)
    with subprocess.Popen(['gzip', '-dc', path], stdout=subprocess.PIPE) as unpacked:
        done = subprocess.run([program, str(MOST)], stdin=unpacked.stdout, capture_output=True, text=True, check=True)
    log(name, done.stderr.strip())
    out = {}
    for row in csv.DictReader(done.stdout.splitlines(), delimiter='\t'):
        if row['a'] != row['b']:
            out[row['a'], row['b']] = int(row['once']), float(row['middle']), int(row['a_with']), int(row['b_with'])
    return out


def sizes(name):
    """How many genes each genome of a set has. Those of its parts are added up."""
    part, theirs = SETS[name]
    genome = {row[0]: row[2] for row in rows(part, 'genome_db')}
    kind = {row[0]: row[3] for row in rows(part, 'method_link_species_set')}
    tree = {row[0] for row in rows(part, 'species_tree_root') if kind[row[1]] == f'{theirs} protein-trees'}
    leaf = {row[0]: genome[row[7]] for row in rows(part, 'species_tree_node') if row[2] in tree and row[7] in genome}
    out = defaultdict(int)
    for row in rows(part, 'species_tree_node_attr'):
        if row[0] in leaf and row[7] != '\\N':
            out[leaf[row[0]]] += int(row[7])
    return out


def check(name, pairs):
    """Compares our numbers of genes that two genomes both have exactly once with those in Ensembl's own statistics."""
    part, _ = SETS[name]
    genome, whole = {}, defaultdict(int)
    for row in rows(part, 'genome_db'):
        genome[row[0]] = row[2]
        whole[row[2]] += 1
    group, theirs = defaultdict(list), {}
    for s, g in rows(part, 'species_set'):
        group[s].append(genome[g])
    two = {row[0]: tuple(group[row[2]]) for row in rows(part, 'method_link_species_set') if row[1] == ORTHOLOGUES}
    for m, tag, value in rows(part, 'method_link_species_set_tag'):
        if tag == 'n_protein_one-to-one_groups' and len(two.get(m, ())) == 2:
            theirs[two[m]] = theirs[two[m][::-1]] = int(value)
    away = [abs(pairs[x][0] - theirs[x]) for x in pairs if x in theirs and whole[x[0]] == whole[x[1]] == 1]         # not those that are compared in parts
    log(f'{name}: {len(pairs)} pairs of genomes. Ensembl has its own number for {len(away)} of them: {away.count(0)} are the same as ours, the largest difference is {max(away)} genes')


def organisms(numbers):
    """NCBI's number -> its name for the organism."""
    with open(raw('ncbi', 'merged.dmp'), encoding='utf8') as f:
        now = {int(a): int(b) for a, b in (line.rstrip('\t|\n').split('\t|\t') for line in f)}
    called = {}
    with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
        for line in f:
            n, name, _, kind = line.rstrip('\t|\n').split('\t|\t')
            if kind == 'scientific name':
                called[int(n)] = name
    return {n: called.get(now.get(n, n), '') for n in numbers}


def main():
    os.makedirs(WORK, exist_ok=True)
    subprocess.run(['gcc', '-O2', '-o', os.path.join(WORK, 'count_genes'), os.path.join(HERE, 'count_genes.c')], check=True)
    with ThreadPoolExecutor(3) as pool:
        pairs = dict(zip(SETS, pool.map(count, SETS)))
    genes, about = {name: sizes(name) for name in SETS}, {}
    for name in SETS:
        check(name, pairs[name])
        here = {genome for two in pairs[name] for genome in two}
        found = [row for row in rows(SETS[name][0], 'genome_db') if row[2] in here]
        parts = Counter(row[2] for row in found if row[7] not in ('\\N', 'U'))          # \N: the whole genome. U: what nobody could place on a chromosome
        about.update({row[2]: (row[3], int(row[1]), parts[row[2]] or '') for row in found})
    called = organisms({number for _, number, _ in about.values()})
    order = {genome: i for i, genome in enumerate(sorted(about), 1)}
    folder = os.path.join(HERE, 'ensembl')
    os.makedirs(os.path.join(folder, 'pairs'), exist_ok=True)
    with open(os.path.join(folder, 'genomes.csv'), 'w', encoding='utf8', newline='') as f:
        table = csv.writer(f, lineterminator='\n')
        table.writerow(['id', 'name', 'assembly', 'number', 'organism', 'parts', *SETS])
        for genome, i in order.items():
            assembly, number, parts = about[genome]
            table.writerow([i, genome, assembly, number, called[number], parts, *(genes[name].get(genome, '') for name in SETS)])
    for name in SETS:
        lines = sorted((order[a], order[b], once, middle, x, y) if order[a] < order[b] else (order[b], order[a], once, middle, y, x) for (a, b), (once, middle, x, y) in pairs[name].items())
        text = 'a,b,once,middle,a_with,b_with\n' + ''.join(f'{a},{b},{once},{middle:g},{x},{y}\n' for a, b, once, middle, x, y in lines)
        with open(os.path.join(folder, 'pairs', name + '.csv.gz'), 'wb') as f, gzip.GzipFile('', 'wb', 9, f, 0) as z:
            z.write(text.encode())
    log(len(order), 'genomes,', sum(map(len, pairs.values())), 'pairs')


if __name__ == '__main__':
    main()
