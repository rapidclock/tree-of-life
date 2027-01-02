"""Part of step 13. Finds the genomes in NCBI's lists, and the organisms on the tree that they belong to. Used by dna.py.

NCBI, the National Center for Biotechnology Information in the United States, lists every genome that researchers have made public.
"""
import re
import statistics
from bisect import bisect_left
from collections import defaultdict, namedtuple
from difflib import SequenceMatcher

from common import curated, log, raw
from doubles import stem
from points import plain

# What NCBI found out about an entry (https://www.ncbi.nlm.nih.gov/datasets/docs/v2/data-processing/policies-annotation/genome-processing/genome_notes/).
# With one of these it is not the genome of the species that it is listed under, or not of one species alone.
NOT_THIS = {'unverified source organism', 'metagenome', 'mixed culture', 'chimeric', 'hybrid'}
# With one of these another entry is better, if there is one.
POOR = {'contaminated', 'fragmented assembly', 'genome length too large', 'genome length too small', 'low quality sequence', 'misassembled', 'partial', 'sequence duplications', 'missing metadata',
        'exclude a genome from reference genome consideration'}
TOO_SMALL = {'genome length too small', 'partial'}
# How far the letters have been put together, best first.
LEVELS = {'Complete Genome': 3, 'Chromosome': 2, 'Scaffold': 1, 'Contig': 0}
# These hold both copies of each chromosome, or the second copy only, so their letters cannot be compared with those of others.
TWO_COPIES = {'diploid', 'unresolved-diploid', 'alternate-pseudohaplotype'}

Entry = namedtuple('Entry', 'id reference taxon species organism kind level date pair notes copies letters genes')
KEEP = 25           # entries of one organism that are looked at. Some microbes have hundreds of thousands.
INFORMAL = re.compile(r' \(nom\. (inval|nud|ined)\.\)$')         # NCBI's note on a name that was not published by the rules. It is still about the same organism
MORE = 1.4          # a genome that is so many times larger than its measured size holds parts of it twice, or one of the two is wrong


def entries(name):
    """The genomes in one of NCBI's lists that are meant to be whole and belong to the species they are listed under. Viruses are not on this tree."""
    with open(raw('genomes', name), encoding='utf8', errors='replace') as f:
        next(f)
        at = {title: i for i, title in enumerate(next(f).lstrip('#').rstrip('\n').split('\t'))}
        names = ('assembly_accession', 'refseq_category', 'taxid', 'species_taxid', 'organism_name', 'infraspecific_name', 'assembly_level', 'seq_rel_date', 'gbrs_paired_asm', 'excluded_from_refseq', 'assembly_type', 'genome_size_ungapped', 'protein_coding_gene_count')
        columns, group, whole = [at[x] for x in names], at['group'], at['genome_rep']
        for line in f:
            c = line.rstrip('\n').split('\t')
            if len(c) < len(at) or c[group] == 'viral' or c[whole] != 'Full':
                continue
            e = Entry(*(c[i] for i in columns))
            notes = set() if e.notes == 'na' else set(e.notes.split('; '))
            if notes & NOT_THIS or not e.letters.isdigit():
                continue
            yield e._replace(reference=e.reference == 'reference genome', taxon=int(e.taxon), species=int(e.species), organism=INFORMAL.sub('', e.organism), notes=notes, copies=e.copies in TWO_COPIES,
                             letters=int(e.letters), genes=int(e.genes) if e.genes.isdigit() else 0)


def quality(e):
    """One copy of each chromosome goes before two. Among those, NCBI's own choice for a species comes first."""
    return not e.copies, e.reference, not e.notes & POOR, LEVELS.get(e.level, 0), e.date


# ---- finding organisms on the tree ------------------------------------------------------------------------------------

# NCBI's number of each large group: how our tree calls it. Names are only compared within the same one, because an animal and a plant can share a name.
KINGDOMS = {33208: ('Metazoa', 'kingdom'), 33090: ('Chloroplastida', 'kingdom'), 4751: ('Fungi', 'kingdom'), 2: ('Bacteria', 'domain'), 2157: ('Archaea', 'domain')}
OTHER_NAMES = {'synonym', 'equivalent name', 'authority', 'genbank synonym'}
AUTHORS = r'(?!(?:de|del|da|di|du|dos|la|le|van|von|den|der|ex|et|and|in|non|nec|sensu|auct|cf|aff|emend)\b)'          # small words in front of a name of a person
TWO_WORDS = re.compile(r'\[?([A-Z][a-z-]+)\]? (?:\([A-Z][a-z]+\) )?(x )?([a-z][a-z-]+)(?: (subsp\. |var\. |f\. )?' + AUTHORS + r'([a-z][a-z-]+))?')
BELOW = {'subspecies', 'strain or sample', 'variety', 'forma', ''}
# NCBI's ranks for parts of a species that our tree can have as a species of its own. A strain is no such part: NCBI moves it when it turns out to be something else.
PARTS = {'subspecies', 'varietas', 'forma'}
# NCBI's working names for organisms that nobody has identified for certain, and names that it had to tell apart: "(ex Wu et al. 2025)" is not the species that had the name before.
UNNAMED = re.compile(r"""\b(sp|cf|aff|nr)\.|['"]|\(ex """)


def words(name):
    """The words of a name, without signs that say how sure it is."""
    return name.replace('Candidatus ', '').replace('[', '').replace(']', '').split(' ')


def without_brackets(name):
    """A name without the brackets that NCBI puts around a genus as long as the species waits for its right one: [Clostridium] scindens."""
    return re.sub(r'^\[([A-Z][a-z-]+)\] ', r'\1 ', name)


def same_part(name):
    """Whether this is the part of a species that has the name of the species itself: Microceris viriditas viriditas."""
    name = words(name)
    return len(name) > 2 and name[1] == name[-1]


def alike(a, b):
    """Whether two names of an organism differ only in the genus, an ending or the spelling, or are about the same strain."""
    a, b = words(a), words(b)
    if len(a) < 2 or len(b) < 2:
        return False
    return 'sp.' in (a[1], b[1]) or len(a) > 2 and len(b) > 2 and a[-1] == b[-1] or SequenceMatcher(None, a[1], b[1]).ratio() >= .75 and len(a) == len(b)


def same_word(a, b):
    """Whether two names have the same second word. It stays with a species when the species is moved to another genus, apart from its ending."""
    a, b = words(a), words(b)
    return len(a) > 1 and len(b) > 1 and stem(a[1].lower()) == stem(b[1].lower())


class Finder:
    """Finds organisms of NCBI on the tree, by the name in its list and by NCBI's number, which Open Tree keeps. Neither is enough alone. Open Tree files some
    species under others, such as the wild rice Oryza nivara under rice. And two species can have had one name: for NCBI the great spotted woodpecker and a
    woodcreeper are one bird, because both have been called major in genera of woodpeckers. genome_namesakes.csv settles such cases by hand."""

    def __init__(self, t, shelf, more=None):
        """more: NCBI's number -> its name, for other organisms that are asked for."""
        self.t, self.listed, self.now, self.apart = t, {n: s.best[0].organism for n, s in shelf.items()}, {}, {}
        self.name = {s.best[0].species: '' for s in shelf.values()} | (more or {}) | self.listed            # a species can be in the list only through its strains
        self.numbered = self.by_number()
        with open(raw('ncbi', 'merged.dmp'), encoding='utf8') as f:
            for line in f:
                before, now = map(int, line.rstrip('\t|\n').split('\t|\t'))
                if before in self.name:                 # NCBI's list can be a little older than its names
                    self.now[before] = now
                    self.name.setdefault(now, self.name[before])
        names = self.name
        self.parent, self.rank = {}, {}
        with open(raw('ncbi', 'nodes.dmp'), encoding='utf8') as f:
            for line in f:
                n, up, rank, _ = line.split('\t|\t', 3)
                self.parent[int(n)], self.rank[int(n)] = int(up), rank
        for n in more or ():
            self.name.setdefault(self.whole(self.now.get(n, n)), '')
        ours = {x for n in names if n in self.numbered for x in self.own(self.numbered[n])}
        self.other, self.known = defaultdict(list), defaultdict(set)        # other names of an organism; who has a name that we use
        with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
            for line in f:
                number, name, _, kind = line.rstrip('\t|\n').split('\t|\t')
                if kind == 'scientific name':
                    if int(number) in names:
                        self.name[int(number)] = INFORMAL.sub('', name)
                elif kind not in OTHER_NAMES:
                    continue
                elif int(number) in names:
                    m = TWO_WORDS.match(name)
                    if m:
                        self.other[int(number)].append(f'{m[1]} {m[3]}' + (f' {m[4] or ""}{m[5]}' if m[5] else ''))
                if plain(name) in ours:
                    self.known[plain(name)].add(int(number))
        self.drop_taken()
        self.inside = {n: [t.within(*group)] for n, group in KINGDOMS.items()}
        taken = sorted(self.inside[n][0] for n in KINGDOMS if n != 4751)
        edges = [0, *(x for pair in taken for x in pair), t.count]
        self.inside[1] = list(zip(edges[::2], edges[1::2]))         # everything else, such as algae and single-celled organisms
        self.nearly = defaultdict(list)
        for i in range(t.count):
            for name, rank in t.nearly[i]:
                if rank == 'species':
                    self.nearly[plain(name)].append(i)
        self.hand = {int(r['number']): None if r['organism'] == '-' else self.called(r['organism'], self.around(int(r['number']))) for r in curated('genome_namesakes.csv')}

    def by_number(self):
        """NCBI's number -> our point, as Open Tree has it."""
        at, numbers, later, out = {int(x[1:]): i for i, x in enumerate(self.t.id) if x.startswith('o')}, {}, {}, {}
        with open(raw('ott', 'forwards.tsv'), encoding='utf8') as f:
            next(f)
            for line in f:
                old, new = line.split('\t')[:2]
                later[int(old)] = int(new)
        with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
            next(f)
            for line in f:
                c = line.split('\t|\t', 5)
                for n in re.findall(r'ncbi:(\d+)', c[4]):
                    numbers.setdefault(int(n), int(c[0]))
        for n, o in numbers.items():
            for _ in range(4):
                if o in at:
                    out[n] = at[o]
                    break
                o = later.get(o)
        return out

    def drop_taken(self):
        """Leaves out the other names that NCBI uses for another species today. Fusarium clavum has been called Fusarium equiseti, but there is a Fusarium equiseti."""
        wanted, taken, kingdom = {plain(x) for names in self.other.values() for x in names}, defaultdict(set), lambda n: self.up(n, KINGDOMS.__contains__)
        with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
            for line in f:
                number, name, _, kind = line.split('\t|\t')
                if kind.startswith('scientific name') and plain(name) in wanted:
                    taken[plain(name)].add(int(number))
        for n, names in self.other.items():
            there = lambda name: {self.whole(q) for q in taken.get(plain(name), ()) if kingdom(q) == kingdom(n)}
            self.other[n] = [x for x in names if not there(x) or self.whole(n) in there(x)]

    def goes_by(self, i, name):
        """Whether a name on our point i is the organism's own. Some points hold a second species, because no study has told the two apart."""
        return self.t.rank[i] != 'species' or (plain(self.t.name[i]) + ' ').startswith(plain(name) + ' ')

    def own(self, i):
        t = self.t
        return {plain(x) for x in (t.name[i], *t.older[i], *(name for name, rank in t.also[i] if rank != 'species' or self.goes_by(i, name))) if ' ' in x}

    def up(self, n, stop):
        """The closest number around n, or n itself, for which stop is true. 1 is the root."""
        while n > 1 and not stop(n):
            n = self.parent.get(n, 1)
        return n

    def whole(self, n):
        """The species that a number of NCBI belongs to."""
        return self.up(n, lambda n: self.rank.get(n) == 'species')

    def those(self, name, which, inside):
        """Our points with this name here. If several have it, those that are alive."""
        t = self.t
        points = {i for i in which(plain(name)) if any(a <= i < b for a, b in inside)}
        return {i for i in points if t.gone[i] < t.tips[i]} if len(points) > 1 else points

    def one(self, name, which, inside):
        """The only point with this name here."""
        points = self.those(name, which, inside)
        return points.pop() if len(points) == 1 else None

    def around(self, n):
        """The parts of the tree in which the names are compared."""
        return self.inside[self.up(self.now.get(n, n), KINGDOMS.__contains__)]

    def titled(self, name):
        """Our points that go by this name today. This and the next one take a name in plain letters."""
        return [i for i in self.t.index().get(name, ((), ()))[0] if self.goes_by(i, name)]

    def former(self, name):
        """Our points that had this name before, or have it in another list."""
        return self.t.index().get(name, ((), ()))[1]

    def called(self, name, inside):
        """Our point that goes by this name today."""
        return self.one(name, self.titled, inside)

    def find(self, n):
        """NCBI's number -> our point, and how it was found. A name goes before the number, because NCBI has joined the numbers of some species by mistake."""
        if n in self.hand:
            return self.hand[n], 'by hand'
        t, m, inside = self.t, self.now.get(n, n), self.around(n)
        names, k = list(dict.fromkeys(filter(None, (self.listed.get(n), self.name.get(m))))), self.numbered.get(n, self.numbered.get(m))
        other = [] if any(' x ' in x for x in names) else self.other.get(m, [])         # other names of a cross are often those of its parents
        i = next((i for i in (self.called(x, inside) for x in names) if i is not None), None)
        if i is not None:
            if k not in (i, None) and t.rank[i] == t.rank[k] == 'species':
                self.apart[n] = names[0], i, k
            return i, 'name'
        if k is not None:
            ours = self.own(k)
            if not ours.isdisjoint(map(plain, (*names, *other))):
                return k, 'number'
            if any(alike(x, t.name[k]) for x in names) and all(self.whole(o) == self.whole(m) for x in ours for o in self.known.get(x, ())):
                return k, 'number, another genus or spelling'
        if any(map(UNNAMED.search, names)):
            other = []
        for some, which, how in ((names, self.former, 'our former name'), (other, self.titled, "NCBI's other name"), (names, lambda x: self.nearly.get(x, ()), 'nearly'), (other, self.former, "NCBI's other name, our former name")):
            found = [self.those(x, which, inside) for x in some]
            sure, every = {i for x in found if len(x) == 1 for i in x}, {i for x in found for i in x}
            same = {i for i in every if same_word(t.name[i], names[-1])}
            if len(sure) != 1 or k is not None and how != 'our former name':
                sure = same         # several species have had this name, or NCBI's number leads to another one: then only if the species has kept its second word
            if len(sure) == 1:
                return sure.pop(), how
            if every and how == 'our former name':
                return None, 'not found, several species have had its name'
        return None, 'not found' if k is None else 'not found, the number leads to another species'

    def calls(self, n, name):
        """Whether NCBI uses this name for its organism n: 0 as its own name, 1 as another name of it, 2 not at all."""
        m = self.now.get(n, n)
        return 0 if plain(name) in (plain(without_brackets(x)) for x in (self.listed.get(n, ''), self.name.get(m, ''))) else 1 if plain(name) in map(plain, self.other.get(m, ())) else 2

    def species(self, i):
        """The species that a strain or a subspecies belongs to."""
        t = self.t
        while t.rank[i] in BELOW and t.up[i] >= 0:
            i = t.up[i]
        return i if t.rank[i] == 'species' else None


# ---- choosing a genome for each page ----------------------------------------------------------------------------------

class Shelf:
    """The entries of one organism: the best ones, and when it first got one with at least so many letters."""

    def __init__(self):
        self.best, self.steps = [], []

    def add(self, e):
        self.best.append(e)
        if len(self.best) > 2 * KEEP:
            self.trim()

    def trim(self):
        self.best = sorted(self.best, key=quality, reverse=True)[:KEEP]

    def seen(self, date, letters):
        if not any(d <= date and n >= letters for d, n in self.steps):
            self.steps = [(d, n) for d, n in self.steps if not (d >= date and n <= letters)] + [(date, letters)]


def shelves():
    """NCBI's number -> its entries, and the counts of genes: an entry without its version -> (entry in RefSeq, genes, letters)."""
    shelf, newest = defaultdict(Shelf), ''
    for e in entries('genbank.txt'):
        shelf[e.taxon].add(e)
        shelf[e.taxon].seen(e.date, e.letters)
        newest = max(newest, e.date)
    for s in shelf.values():
        s.trim()
    for e in entries('genbank_before.txt'):         # earlier versions that NCBI has replaced
        if e.taxon in shelf:
            shelf[e.taxon].seen(e.date, e.letters)
    genes = {e.pair.split('.')[0]: (e.id, e.genes, e.letters) for e in entries('refseq.txt') if e.genes}
    return shelf, genes, newest


def places(t, finder, n, whole):
    """Where NCBI's organism n of the species `whole` belongs on our tree: its own point if it is a strain or a subspecies and has one, the point of its species, which of
    the two numbers led to that, and how n was found."""
    (i, how), up, name = finder.find(n), finder.find(whole)[0], finder.listed.get(n) or finder.name.get(n, '')
    own, species, by = None, None if up is None else finder.species(up), whole
    if i is not None and t.rank[i] in BELOW:
        own = i
    elif i is not None and t.rank[i] == 'species' and i != species and (n == whole or finder.rank.get(n) in PARTS and (up is None or not same_part(name)) or plain(name) == plain(t.name[i])):
        species, by = i, n
    wrong = re.match(r'\[(\S+ \S+)\] ', name)                         # "[Limnothrix rosea] IAM M-220": for NCBI, this strain is no Limnothrix rosea
    if species is not None and wrong and wrong[1] == t.name[species]:
        species = None
    return own, species, by, how


def belongs(t, finder, shelf):
    """Our point -> NCBI's numbers, surest first. A genome of a subspecies or a strain belongs to its own point, if the tree has one, and to its species.
    If NCBI has split a species of ours, the part that has our name comes first. If it has joined two of ours, each page gets the strains that still have its name.
    A subspecies of NCBI can be a species of ours, but not the one that has the name of the species itself."""
    of, how = defaultdict(list), {}
    for n, s in shelf.items():
        whole = s.best[0].species
        own, up, by, how[n] = places(t, finder, n, whole)
        if own is not None:
            of[own].append((0, n))
        if up is not None:
            of[up].append((finder.calls(by, t.name[up]), n))
        name = ' '.join(finder.listed[n].split(' ')[:2])
        if n != whole and finder.rank.get(n) not in PARTS and finder.calls(whole, name) == 1:
            i = finder.called(name, finder.around(n))
            if i not in (None, up) and t.rank[i] == 'species':
                of[i].append((3, n))
    return of, how


Genome = namedtuple('Genome', 'entry letters genes annotated first')


def choose(t, of, shelf, genes, measured):
    """Our point -> the genome that its page shows. measured: our point -> the size of its genome from other sources, if several agree."""
    by_hand = {r['organism']: r for r in curated('genomes.csv')}
    wanted = {bare(r['entry']) for r in by_hand.values()}
    every = {bare(e.id): e for s in shelf.values() for e in s.best if bare(e.id) in wanted}
    log('genomes chosen by hand that are not in the list any more:', [x for x in wanted - set(every) if x != '-'])
    places = {t.name[i]: i for i in range(t.count) if t.name[i] in by_hand}
    out = {}
    for i in {*of, *places.values()}:
        row, numbers = by_hand.get(t.name[i]) if places.get(t.name[i]) == i else None, of.get(i, [])
        if row and row['entry'] == '-':
            continue
        options = [x[-1] for x in sorted(((-rank, *quality(e), e.letters, e) for rank, n in numbers for e in shelf[n].best), key=lambda x: x[:-1], reverse=True)]
        size = measured.get(i, 0)
        fits = lambda e: not e.copies and (not size or e.letters <= MORE * size)
        if row and bare(row['entry']) in every:
            options = [every[bare(row['entry'])]]
        elif not options:
            continue
        e = options[0] if fits(options[0]) else next((x for x in options if fits(x) and not x.notes & POOR and (not size or x.letters >= .6 * size)), options[0])
        letters = e.letters if fits(e) else 0               # else it holds both copies of each chromosome, or the sources do not agree
        twins = ((genes[bare(x.id)], x) for x in (e, *options) if x.taxon == e.taxon and bare(x.id) in genes and not x.copies)       # the same genome, else another one of the same organism
        annotated, count = next(((name, n) for (name, n, long), x in twins if letters / 1.4 < long < letters * 1.4), ('', 0)) if letters else ('', 0)
        same = [n for _, n in numbers if shelf[n].best[0].species == e.species]         # no year from a species of ours that is another one for NCBI
        first = row['first'] if row and row['first'] else min((d for n in same for d, k in shelf[n].steps if k >= e.letters / 10), default=e.date)      # not one of the entries with only pieces
        out[i] = Genome(e, letters, count, annotated, int(first[:4]))
    for i in [i for i in out if t.rank[i] != 'species']:            # a strain with a page of its own can have been the first of its species
        up = t.up[i]
        while up >= 0 and t.rank[up] != 'species':
            up = t.up[up]
        if up in out and out[up].entry.species == out[i].entry.species and not by_hand.get(t.name[up], {}).get('first'):
            out[up] = out[up]._replace(first=min(out[up].first, out[i].first))
    return out


bare = lambda entry: entry.split('.')[0].replace('GCF_', 'GCA_')           # without the version, and the same in GenBank and RefSeq


def pieces(t, chosen):
    """Entries that NCBI lists as whole, although they hold only a small part of the genome."""
    microbe = [t.within('Bacteria', 'domain'), t.within('Archaea', 'domain')]
    order = sorted(i for i, g in chosen.items() if t.rank[i] == 'species')
    size = [chosen[i].entry.letters for i in order]

    def others(i, least, most=None):
        """The middle number of letters in the smallest group around a species that has enough other species with a genome."""
        q = t.up[i]
        while q >= 0 and (most is None or t.last[q] - t.number[q] < most):
            a, b = bisect_left(order, q), bisect_left(order, bisect_left(t.number, t.last[q] + 1))
            if b - a > least:
                return statistics.median(size[k] for k in range(a, b) if order[k] != i)
            q = t.up[q]
        return 0

    out = {}
    for i, g in chosen.items():
        e = g.entry
        if any(a <= i < b for a, b in microbe):
            if e.letters < 100_000:
                out[i] = 'fewer letters than any genome of a bacterium'
        elif e.notes & TOO_SMALL:
            out[i] = 'NCBI: ' + ', '.join(sorted(e.notes & TOO_SMALL))
        elif e.letters < 2_100_000:
            out[i] = 'fewer letters than any genome of a complex cell'
        elif LEVELS.get(e.level, 0) < 2:
            near, wide = others(i, 3, 250_000), others(i, 8)
            if e.letters < near / 10 or e.letters < wide / 100:
                out[i] = f'less than a tenth of its relatives, {round(near or wide)}'
    return out
