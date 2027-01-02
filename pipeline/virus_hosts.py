"""Step 14. Finds the hosts of the viruses on the tree, and writes site/data/viruses/hosts.json. Run it again after every change
of the tree, because the numbers of the points change. It needs points.mjs, and it changes nothing else.

Which virus was found in which organism comes from Virus-Host DB. It names each host by its number at NCBI, and Open Tree keeps the
same numbers. So a host is found by its number first, and by its name only if that fails. The rules are in README.md, "Viruses".
"""
import csv
import json
import os
import re
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict

from common import OUT, WORK, curated, log, raw, without_brackets
from points import LOW, Points

csv.field_size_limit(1 << 24)
FOLDER = os.path.join(OUT, 'viruses')

# The large parts of life: number at NCBI, the official list's word for hosts from there, and the group on the tree. The first that fits counts.
LIFE = [(7742, 'vertebrates', 'Vertebrata', 'subphylum'), (33208, 'invertebrates', 'Metazoa', 'kingdom'), (4751, 'fungi', 'Fungi', 'kingdom'), (33090, 'plants', 'Chloroplastida', 'kingdom'),
        (2, 'bacteria', 'Bacteria', 'domain'), (2157, 'archaea', 'Archaea', 'domain'), (2759, 'protists', 'Eukaryota', 'domain')]
LAND_PLANTS = 3193
# Kinds of a species that have a name of their own and can be on the tree by themselves, such as the dog. Anything smaller, such as a strain, counts as its species.
KINDS = {'subspecies', 'varietas', 'forma'}
NAMES = {'scientific name', 'synonym', 'equivalent name', 'genbank synonym', 'includes'}
GENUS, GROUP, SCATTERED = 1, 2, 4           # how a host is shown, see DATA.md

plain = lambda name: ' '.join(re.findall(r'[a-z0-9]+', name.lower()))
stem = lambda name: re.sub(r'(.)\1', r'\1', re.sub(r'(i|us|um|a|ae|is|e|ense|ensis)$', '', plain(name).split(' ')[-1]))          # without the ending, and with single letters


class Ncbi:
    """The part of NCBI's taxonomy that the hosts need."""

    def __init__(self, hosts):
        with open(raw('ncbi', 'merged.dmp')) as f:
            self.merged = {int(a): int(b) for a, b in (line.split('|')[:2] for line in f)}
        nodes = {}
        with open(raw('ncbi', 'nodes.dmp'), encoding='utf8') as f:
            for line in f:
                number, up, rank, _ = line.split('\t|\t', 3)
                nodes[int(number)] = int(up), rank
        self.nodes, self.names = {}, defaultdict(list)
        for h in hosts:
            h = self.now(h)
            while h in nodes and h != 1 and h not in self.nodes:
                self.nodes[h] = nodes[h]
                h = nodes[h][0]
        with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
            for line in f:
                number, name, _, kind = line.rstrip('\t|\n').split('\t|\t')
                if int(number) in self.nodes:
                    self.names[int(number)].insert(0 if kind == 'scientific name' else len(self.names[int(number)]), (without_brackets(name), kind))

    def now(self, h):
        """Two records for the same organism become one from time to time."""
        return self.merged.get(h, h)

    def name(self, h):
        return self.names[h][0][0]

    def all(self, h):
        """Every name that it has or had. Some are in quotes, with the authors behind them."""
        return [re.sub(r'^"([^"]+)".*', r'\1', name) for name, kind in self.names[h] if kind in NAMES]

    def rank(self, h):
        return self.nodes[h][1]

    def line(self, h):
        """The organism and every group around it, from small to large."""
        line = []
        while h in self.nodes:
            line.append(h)
            h = self.nodes[h][0]
        return line

    def up(self, h, rank):
        return next((g for g in self.line(h) if self.rank(g) == rank), None)

    def part(self, h):
        line = set(self.line(h))
        return next((k for k, part in enumerate(LIFE) if part[0] in line), None)


class Tree:
    """Where organisms and groups are on the tree of the website."""

    def __init__(self, ncbi):
        self.ncbi, self.points = ncbi, Points()
        t = self.points
        self.by_id = {id: i for i, id in enumerate(t.id) if id.startswith('o')}
        self.parts = [self.span(*t.within(group, rank)) for _, _, group, rank in LIFE]
        self.scattered = defaultdict(set)         # groups that are not one branch, such as E. coli: the branch with most of their members
        with open(os.path.join(WORK, 'scattered.tsv'), encoding='utf8') as f:
            for line in f:
                number, rank, name = line.rstrip('\n').split('\t')
                self.scattered[name].add(int(number))
        self.ids = defaultdict(list)              # number at NCBI -> ids in Open Tree, each with the number that it has there
        with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
            for line in f:
                if 'ncbi:' in line:
                    id, _, _, _, sources, _ = line.split('\t|\t', 5)
                    for n in map(int, re.findall(r'\bncbi:(\d+)', sources)):
                        if ncbi.now(n) in ncbi.nodes:
                            self.ids[ncbi.now(n)].append((f'o{id}', n))
        self.decided = {int(r['ncbi']): r for r in curated('virus_hosts.csv')}
        self.unsure, self.used = [], set()

    def span(self, a, z):
        return self.points.number[a], self.points.last[a]

    def inside(self, number, part):
        """Is it in the right part of life? A number of the website can be that of a branch without a name."""
        if part is None:
            return True
        inner = [k for k in range(part) if self.parts[part][0] <= self.parts[k][0] and self.parts[k][1] <= self.parts[part][1]]
        return self.parts[part][0] <= number <= self.parts[part][1] and not any(self.parts[k][0] <= number <= self.parts[k][1] for k in inner)

    def living(self, i):
        return self.points.gone[i] < self.points.tips[i]

    def single(self, number):
        """Is it one organism, and not a group?"""
        i = bisect_left(self.points.number, number)
        return i < self.points.count and self.points.number[i] == number and self.points.tip[i]

    def near(self, h, i):
        """Is this the organism of NCBI, and not another one with the same name? Then a group smaller than a class is around both."""
        t, line = self.points, {self.ncbi.name(g) for g in self.ncbi.line(h)}
        return any(name in line for name, rank in t.around(i) if rank in ('order', 'suborder', 'infraorder', 'superfamily', 'family', 'subfamily', 'tribe', 'subtribe'))

    def find(self, h):
        """(number of the point that is this organism or group, is it a group that is not one branch?), or None."""
        t, ncbi, part, decided = self.points, self.ncbi, self.ncbi.part(h), self.decided.get(h)
        if decided:
            self.used.add(h)
            if decided['as'] == 'genus':
                return None
        here = lambda i: self.living(i) and self.inside(t.number[i], part)
        shown = lambda i: {plain(name) for name in [t.name[i], *(n for n, _ in t.also[i])] if name}
        now, own = plain(ncbi.name(h)), {plain(name) for name in ncbi.all(h)}
        found = [(self.by_id[id], n == h) for id, n in self.ids[h] if id in self.by_id and here(self.by_id[id])]

        def named(names):
            for name in names:
                if ncbi.rank(h) in KINDS | {'species'}:
                    i, _ = t.find(name, [self.places(part)])
                    if i is not None and here(i) and self.near(h, i):
                        return t.number[i], False
                groups = {t.number[i] for i, _ in t.groups.get(name, ()) if here(i)}
                if len(groups) == 1:
                    return groups.pop(), False
                groups = {n for n in self.scattered.get(name, ()) if self.inside(n, part)}
                if len(groups) == 1:
                    return groups.pop(), True

        # A new genus keeps the second word of the name. If that is another one too, the two databases can mean different organisms.
        same = lambda i: decided or shown(i) & own or {stem(n) for n in shown(i)} & {stem(n) for n in own}
        at = next(((t.number[i], False) for i, _ in found if now in shown(i)), None)
        at = at or next(((t.number[i], False) for i, itself in found if itself and same(i)), None)
        at = at or named(dict.fromkeys([ncbi.name(h), *(name for name in ncbi.all(h) if stem(name) == stem(now))]))
        at = at or next(((t.number[i], False) for i, _ in found if same(i)), None)
        if not at and found:
            self.unsure.append((h, ncbi.name(h), t.name[found[0][0]]))
        return at

    def places(self, part):
        a, z = self.parts[part] if part is not None else (self.points.number[0], self.points.last[0])
        return bisect_left(self.points.number, a), bisect_right(self.points.number, z)


def records(species, called):
    """Every virus and host that Virus-Host DB connects: {(species, number of the host at NCBI)}. The name of the virus tells its species,
    and if the official list does not have this name, the groups around the virus at NCBI do."""
    found, count = set(), Counter()
    with open(raw('viruses', 'virushostdb.tsv'), encoding='utf8', newline='') as f:
        for r in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE):
            around = next((x for x in reversed([x.strip() for x in r['virus lineage'].split(';')] + [r['virus name']]) if x in species), None)
            listed = called.get(plain(r['virus name']), {around})
            s, host = around if around in listed else next(iter(listed)) if len(listed) == 1 else None, r['host tax id'].strip()
            if s is None:
                count['of viruses that are not in the official list'] += 1
            elif host in ('', '1'):
                count['without a host'] += 1
            elif not r['evidence'].strip():
                count['without evidence'] += 1
            else:
                found.add((s, int(host)))
    log(f'{len(found):,} viruses and hosts. Left out:', ', '.join(f'{n:,} records {why}' for why, n in count.most_common()))
    return found


def fits(ncbi, h, said):
    """Does the host belong to the kind of organisms that the official list names? Its "algae" and "protists" are partly plants at NCBI."""
    part = LIFE[ncbi.part(h)][1]
    return part in said or part in ('plants', 'protists') and said & {'algae', 'protists'} and LAND_PLANTS not in ncbi.line(h)


def main():
    with open(os.path.join(FOLDER, 'map.json'), encoding='utf8') as f:
        listed = json.load(f)
    with open(os.path.join(FOLDER, 'texts.json'), encoding='utf8') as f:
        pages = json.load(f)['pages']
    with open(os.path.join(OUT, 'meta.json'), encoding='utf8') as f:
        version = json.load(f)['version']
    rows = [line.split('\t') for line in listed['species'].split('\n')]
    place, called = {r[0]: i for i, r in enumerate(rows)}, defaultdict(set)
    for r in rows:
        if r[1]:
            called[plain(r[1])].add(r[0])
    pairs = records(place, called)
    written = [(page['species'], h[1]) for page in pages for h in page['hosts']]
    ncbi = Ncbi({h for _, h in pairs} | {h for _, h in written})
    tree = Tree(ncbi)

    # Which of these links can be trusted?
    links, count = defaultdict(set), Counter()
    for s, h in sorted(pairs):
        h = ncbi.now(h)
        said = [x for x in listed['origins'][int(rows[place[s]][4])].split(', ') if x]
        if h not in ncbi.nodes:
            count['with a host that NCBI does not know any more'] += 1
        elif ncbi.part(h) is None:
            count['with another virus as the host'] += 1
        elif all(x.endswith('(S)') for x in said):
            count['of viruses that are only known from a sample, so that the host is not certain'] += 1
        elif not fits(ncbi, h, {x for x in said if not x.endswith('(S)')}):
            count['that contradict the official list'] += 1
        else:
            links[s].add(h)
    log('Left out:', ', '.join(f'{n:,} {why}' for why, n in count.most_common()))

    # Where is each host on the tree?
    hosts, number_of, shown = [], {}, {}

    def show(h):
        """Place of this host in the list `hosts`."""
        if h in shown:
            return shown[h]
        species, genus, at = ncbi.up(h, 'species'), ncbi.up(h, 'genus'), None
        own = species or h
        if species and h != species and ncbi.rank(h) in KINDS:
            at = tree.find(h)
            own = h if at else species
        unnamed = species and re.fullmatch(r'\S+ sp\.( \(.*\))?', ncbi.name(species))          # "Aedes sp." is any mosquito of this genus
        if unnamed:
            own = next(g for g in ncbi.line(species)[1:] if not ncbi.name(g).startswith('unclassified'))
        elif not species and genus and plain(ncbi.name(h)).split(' ')[0] == plain(ncbi.name(genus)):        # a subgenus with the name of its genus
            own = genus
        if own not in number_of:
            how = 0 if ncbi.up(own, 'species') else GROUP
            at = at or tree.find(own)
            if not at and not how and genus:
                at = tree.find(genus)
                if at and not tree.single(at[0]):          # not if it stands for another species, the only one of this genus on the tree
                    how = GENUS
                else:
                    at = None
            number_of[own] = len(hosts)
            hosts.append([ncbi.name(own), own, at[0] if at else -1, how + (SCATTERED if at and at[1] else 0), *([ncbi.name(genus)] if how == GENUS else [ncbi.rank(own)] if how == GROUP else [])])
        shown[h] = number_of[own]
        return shown[h]

    lines = [' '.join(map(str, sorted({show(h) for h in links[r[0]]}))) for r in rows]
    for _, h in written:
        show(ncbi.now(h))
    for h, name, other in tree.unsure:
        log(f'  not sure: {name} (NCBI {h}) is {other} at Open Tree. Decide in curated/virus_hosts.csv, until then its genus counts')
    unused = set(tree.decided) - tree.used
    if unused:
        log('  not needed any more in curated/virus_hosts.csv:', unused)
    lost = [h[0] for h in hosts if h[2] < 0]
    log(f'{sum(1 for x in lines if x):,} of {len(rows):,} species have a host. {len(hosts):,} hosts, {len(hosts) - len(lost):,} on the tree, {sum(h[3] & GENUS for h in hosts)} of them by their genus')
    log('Not on the tree:', ', '.join(lost))
    out = dict(version=version, list=listed['release'], species=len(rows), hosts=hosts, links='\n'.join(lines))
    with open(os.path.join(FOLDER, 'hosts.json'), 'w', encoding='utf8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    log(f'hosts.json: {os.path.getsize(os.path.join(FOLDER, "hosts.json")) // 1000} kB for version {version}')


if __name__ == '__main__':
    main()
