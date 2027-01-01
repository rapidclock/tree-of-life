"""What checklists of species say: the Catalogue of Life, its extended release, GBIF, NCBI and Open Tree's own list of other names. For catalogue.py."""
import collections
import zipfile

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv

from common import log, raw
from status import plain

ACCEPTED, SYNONYM = {'accepted', 'provisionally accepted'}, {'synonym', 'ambiguous synonym', 'misapplied'}
SPECIES_RANKS = ['species', 'subspecies', 'variety', 'form', 'infraspecific name']
Species = collections.namedtuple('Species', 'written author up status cross note extinct kind source family order')


def table(file, want, names=None):
    """Some columns of a large table with tabs between its columns, all as text."""
    if names is None:
        names = [h.split(':')[-1] for h in file.readline().decode().rstrip('\n').split('\t')]
    return pa.csv.read_csv(file, read_options=pa.csv.ReadOptions(column_names=names, block_size=1 << 26),
                           parse_options=pa.csv.ParseOptions(delimiter='\t', quote_char=False, double_quote=False),
                           convert_options=pa.csv.ConvertOptions(include_columns=want, column_types={w: pa.string() for w in want}, strings_can_be_null=True, null_values=['\\N']))


def usages(archive, want):
    with zipfile.ZipFile(raw(archive)) as z, z.open('NameUsage.tsv') as f:
        return table(f, want)


def rows(t, *names):
    return zip(*(t[n].to_pylist() for n in names))


def one_of(t, column, some):
    return t.filter(pc.is_in(t[column], pa.array(sorted(some), pa.string())))


class Catalogue:
    """The base release of the Catalogue of Life, which experts have put together."""

    def __init__(self):
        t = usages('col.zip', ['ID', 'parentID', 'sourceID', 'status', 'scientificName', 'authorship', 'rank', 'notho', 'nameStatus', 'extinct', 'family', 'order', 'taxGroup'])
        small, accepted = pc.is_in(t['rank'], pa.array(SPECIES_RANKS)), pc.is_in(t['status'], pa.array(sorted(ACCEPTED)))
        self.groups = {i: (plain(name), rank, up, gone == 'true') for i, name, rank, up, gone in
                       rows(t.filter(pc.and_(accepted, pc.invert(small))), 'ID', 'scientificName', 'rank', 'parentID', 'extinct')}
        self.species = t.filter(pc.and_(accepted, pc.equal(t['rank'], 'species')))
        self.others = t.filter(pc.and_(small, pc.is_in(t['status'], pa.array(sorted(SYNONYM)))))
        self.name, self.up, self.about = {}, {}, {}
        for i, name, up in rows(self.species, 'ID', 'scientificName', 'parentID'):
            self.name[i], self.up[i] = plain(name), up
        self.accepted = set(self.name.values())
        # Other names, and those among them that stand for more than one accepted species.
        owner, self.shared = {}, set()
        for name, up in rows(self.others, 'scientificName', 'parentID'):
            name = plain(name)
            if owner.setdefault(name, up) != up:
                self.shared.add(name)
        self.names = self.accepted | set(owner)
        # Lists with more fossils than living species, such as the one of foraminifera. An open note there does not mean "living".
        count = collections.Counter((source, gone == 'true') for source, gone in rows(self.species, 'sourceID', 'extinct'))
        self.fossil_lists = {source for source, gone in count if gone and count[source, True] > count[source, False]}
        log('Catalogue of Life: species', len(self.name), 'groups', len(self.groups), 'lists with mostly fossils', len(self.fossil_lists))

    def details(self, some):
        """What the Catalogue says about some of its species, and their other names: surely, or perhaps, this species."""
        names = ('scientificName', 'authorship', 'parentID', 'status', 'notho', 'nameStatus', 'extinct', 'taxGroup', 'sourceID', 'family', 'order')
        self.about = {i: Species(*((x or '') for x in more)) for i, *more in rows(one_of(self.species, 'ID', some), 'ID', *names)}
        self.older, self.unclear = collections.defaultdict(list), collections.defaultdict(list)
        for up, name, state in rows(one_of(self.others, 'parentID', some), 'parentID', 'scientificName', 'status'):
            (self.older if state == 'synonym' and plain(name) not in self.shared else self.unclear)[up].append(plain(name))

    def above(self, i):
        """The groups around a species or group, from small to large."""
        i, out = self.group_of(i), []
        while i in self.groups and len(out) < 60:
            out.append(i)
            i = self.groups[i][2]
        return out

    def group_of(self, i):
        """The group that a species or group hangs from."""
        return self.about[i].up if i in self.about else self.up[i] if i in self.up else self.groups[i][2]

    def genus(self, up):
        """The genus that a species hangs from, or None. There can be a subgenus in between."""
        while up in self.groups and self.groups[up][1] != 'genus':
            up = self.groups[up][2]
        return up if up in self.groups else None


def families(gbif, missing, cat):
    """Genus of the Catalogue -> its family in GBIF's list, for genera that the Catalogue has in a class but in no family. Both lists must agree about the class."""
    wanted, found = collections.defaultdict(dict), collections.defaultdict(set)
    for g in {cat.genus(cat.group_of(i)) for i in missing} - {None}:
        above = [cat.groups[a] for a in cat.above(g)]
        if not any(x[1] == 'family' for x in above):
            wanted[cat.groups[g][0]][g] = {x[0] for x in above}
    genera = gbif.filter(pc.and_(pc.equal(gbif['rank'], 'GENUS'), pc.equal(gbif['status'], 'ACCEPTED')))
    genera = [x for x in rows(one_of(genera, 'canonical_name', wanted), 'canonical_name', 'class', 'family') if all(x)]
    name = dict(rows(one_of(gbif, 'id', {x for _, *more in genera for x in more}), 'id', 'canonical_name'))
    for genus, large, family in genera:
        for g, around in wanted[genus].items():
            if name[large] in around:
                found[g].add(name[family])
    return {g: some.pop() for g, some in found.items() if len(some) == 1}


def other_lists(missing, unknown, cat):
    """What lists other than the Catalogue say about the names that only the tree has:
    name -> authors, and id of a missing species -> names that a list gives for the same species. Also the missing ones that died out, and `families`."""
    authors, links, gone = collections.defaultdict(list), collections.defaultdict(dict), set()
    ids = collections.defaultdict(set)
    for i in missing:
        ids[cat.name[i]].add(i)

    # The extended release of the Catalogue: the base release and hundreds of other lists, put together by a program.
    t = usages('col_xr.zip', ['ID', 'parentID', 'status', 'rank', 'scientificName', 'authorship', 'extinct'])
    t = t.filter(pc.is_in(t['rank'], pa.array(SPECIES_RANKS)))
    for i in one_of(t.filter(pc.equal(t['extinct'], 'true')), 'ID', missing)['ID'].to_pylist():
        gone.add(i)
    for i, name in rows(one_of(t.filter(pc.is_in(t['status'], pa.array(sorted(SYNONYM)))), 'parentID', missing), 'parentID', 'scientificName'):
        if plain(name) in unknown:
            links[i].setdefault(plain(name), 'extended release')
    for name, author in rows(t.filter(pc.equal(t['rank'], 'species')), 'scientificName', 'authorship'):
        if author and plain(name) in unknown:
            authors[plain(name)].append(author)
    log('extended release read: links for', len(links), 'species, authors for', len(authors), 'names, died out', len(gone))

    # GBIF's backbone.
    names = ('id parent basionym is_synonym status rank nomenclature constituent origin source kingdom phylum class order family genus species name_id scientific_name canonical_name genus_or_above '
             'epithet infra_epithet notho authorship year bracket_authorship bracket_year published issues').split()
    with pa.input_stream(raw('gbif_backbone.txt.gz'), compression='gzip') as f:
        t = table(f, ['id', 'status', 'class', 'family', 'species', 'rank', 'canonical_name', 'authorship', 'year', 'bracket_authorship', 'bracket_year'], names)
    homes = families(t, missing, cat)
    t = t.filter(pc.is_in(t['rank'], pa.array([r.upper().replace(' ', '_') for r in SPECIES_RANKS])))
    t = t.append_column('accepted', pc.coalesce(t['species'], t['id']))
    wanted = collections.defaultdict(set)
    for key, name in rows(one_of(t, 'canonical_name', ids), 'accepted', 'canonical_name'):
        wanted[key] |= ids[name]
    for key, name in rows(one_of(t, 'accepted', wanted), 'accepted', 'canonical_name'):
        if name in unknown:
            for i in wanted[key]:
                links[i].setdefault(name, 'GBIF')
    for name, author, year, first, first_year in rows(one_of(t.filter(pc.equal(t['rank'], 'SPECIES')), 'canonical_name', unknown), 'canonical_name', 'authorship', 'year', 'bracket_authorship', 'bracket_year'):
        told = (f'({first}, {first_year}) ' if first and first_year else f'({first}) ' if first else '') + ', '.join(x for x in (author, year) if x)
        if told.strip():
            authors[name].append(told.strip())
    log('GBIF read: links for', len(links), 'species, authors for', len(authors), 'names, families for', len(homes), 'genera')

    # NCBI's authors and Open Tree's synonyms.
    with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
        for line in f:
            if '\tauthority\t' in line:
                words = line.split('\t|\t')[1].replace('"', '').split(' ')
                name = ' '.join(words[:2])
                if len(words) > 2 and name in unknown and not (words[2].islower() and len(words[2]) > 3):
                    authors[name].append(' '.join(words[2:]))
    return authors, links, gone, homes


def open_tree_links(missing, unknown, cat, tax, links):
    ids = collections.defaultdict(set)
    for i in missing:
        ids[cat.name[i]].add(i)
    with open(raw('ott', 'synonyms.tsv'), encoding='utf8') as f:
        for line in f:
            name, o = line.split('\t|\t', 2)[:2]
            if name in ids and o.isdigit() and int(o) in tax and tax[int(o)][0] in unknown:
                for i in ids[name]:
                    links[i].setdefault(tax[int(o)][0], 'Open Tree')
    log('with Open Tree\'s synonyms: links for', len(links), 'species')
