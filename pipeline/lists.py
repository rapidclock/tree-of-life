"""What checklists of species say: the Catalogue of Life, its extended release, GBIF, NCBI and Open Tree's own list of other names. For catalogue.py."""
import collections
import csv
import re
import zipfile

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv

from common import log, numbers_elsewhere, raw, read_taxonomy, without_brackets
from doubles import Nearly, nearly, stem
from status import CROSS, PARTS, Parts, plain, shown

ACCEPTED, SYNONYM = {'accepted', 'provisionally accepted'}, {'synonym', 'ambiguous synonym', 'misapplied'}
SPECIES_RANKS = ['species', *sorted(PARTS)]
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


def parts_of(t, accepted):
    """The accepted subspecies, varieties and forms. Most lists give an older name of the silverweed to one of its subspecies, not to the species."""
    t = t.filter(pc.and_(accepted, pc.is_in(t['rank'], pa.array(sorted(PARTS)))))
    return Parts((i, (up, plain(name))) for i, up, name in rows(t, 'ID', 'parentID', 'scientificName'))


def extended(names):
    """What the extended release of the Catalogue says about names that the base release does not know: accepted name -> 'extinct', 'living' or 'unknown',
    older name of a species -> the accepted names that it stands for, and older name -> the lists that say so. Also the names of groups that died out."""
    t = usages('col_xr.zip', ['ID', 'parentID', 'sourceID', 'status', 'rank', 'scientificName', 'extinct'])
    small, accepted = pc.is_in(t['rank'], pa.array(SPECIES_RANKS)), pc.is_in(t['status'], pa.array(sorted(ACCEPTED)))
    groups = collections.defaultdict(set)
    for name, mark in rows(t.filter(pc.and_(accepted, pc.invert(small))), 'scientificName', 'extinct'):
        groups[plain(name)].add(mark)
    t, accepted = t.filter(small), accepted.filter(small)
    species, part = t.filter(pc.and_(accepted, pc.equal(t['rank'], 'species'))), parts_of(t, accepted)
    listed, older, sources = dict.fromkeys(names & groups.keys(), 'unknown'), collections.defaultdict(set), collections.defaultdict(set)
    gone = {name for name in names & groups.keys() if groups[name] == {'true'}}
    for name, mark in rows(species, 'scientificName', 'extinct'):
        name = plain(name)
        if name in names:
            word = {'true': 'extinct', 'false': 'living'}.get(mark, 'unknown')
            listed[name] = word if listed.get(name, word) == word else 'unknown'
    found = [(plain(name), part.whole(up)[0], source) for name, up, source in rows(t.filter(pc.equal(t['status'], 'synonym')), 'scientificName', 'parentID', 'sourceID') if plain(name) in names]
    now = {i: plain(name) for i, name in rows(one_of(species, 'ID', {i for _, i, _ in found}), 'ID', 'scientificName')}
    for name, i, source in found:
        if i in now and name not in listed and now[i] != name:
            older[name].add(now[i])
            sources[name].add(source)
    log('extended release: of', len(names), 'names', len(listed), 'are accepted there and', len(older), 'are older names; died out', len(gone))
    return listed, dict(older), sources, gone


def gbif(columns):
    """GBIF's list of names, which a program puts together from many lists."""
    names = ('id parent basionym is_synonym status rank nomenclature constituent origin source kingdom phylum class order family genus species name_id scientific_name canonical_name genus_or_above '
             'epithet infra_epithet notho authorship year bracket_authorship bracket_year published issues').split()
    with pa.input_stream(raw('gbif_backbone.txt.gz'), compression='gzip') as f:
        return table(f, columns, names)


def in_gbif(names):
    """name -> the species that it stands for in GBIF's list, for some names."""
    t, out = gbif(['id', 'species', 'rank', 'canonical_name']), collections.defaultdict(set)
    t = t.filter(pc.equal(t['rank'], 'SPECIES'))
    found = list(rows(one_of(t, 'canonical_name', names), 'canonical_name', 'species', 'id'))
    now = dict(rows(one_of(t, 'id', {species or i for _, species, i in found}), 'id', 'canonical_name'))
    for name, species, i in found:
        out[name].add(now.get(species or i, name))
    return out


def ncbi_names():
    """Every name in NCBI's DNA database: (number of the entry, name, what kind of name it is). Without the sign of a cross."""
    with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
        for line in f:
            i, name, _, kind = line.split('\t|\t')
            yield i, CROSS.sub('', name) if ' x ' in name else without_brackets(name), kind.rstrip('\t|\n')


def ncbi_entries():
    """Returns a function: number of an entry in NCBI's database -> the one of its species, for strains, subspecies and the like."""
    up, species = {}, set()
    with open(raw('ncbi', 'nodes.dmp'), encoding='utf8') as f:
        for line in f:
            i, parent, rank, _ = line.split('\t|\t', 3)
            if rank == 'species':
                species.add(i)
            elif rank not in ('genus', 'family', 'order', 'class', 'phylum'):
                up[i] = parent

    def whole(i):
        at, steps = i, 0
        while at in up and steps < 20:
            at, steps = up[at], steps + 1
        return at if at in species else i
    return whole


def described(name):
    """("Panthera leo", "(Linnaeus, 1758)") from NCBI's "Panthera leo (Linnaeus, 1758)". Nothing for a subspecies or variety."""
    words = name.replace('"', '').split(' ')
    if len(words) > 2 and not (words[2].islower() and len(words[2]) > 3) and words[2] not in ('f.', 'pv.', 'cv.'):
        return ' '.join(words[:2]), ' '.join(words[2:])


def older_names(names, again={}):
    """Name -> (accepted name, author of the older name, is the Catalogue sure?) for each species that the base release of the Catalogue gives this older name.
    again: see status.catalogue_of_life()."""
    t, out = usages('col.zip', ['ID', 'parentID', 'status', 'rank', 'scientificName', 'authorship']), collections.defaultdict(list)
    t = t.filter(pc.is_in(t['rank'], pa.array(SPECIES_RANKS)))
    accepted = pc.is_in(t['status'], pa.array(sorted(ACCEPTED)))
    part, found = parts_of(t, accepted), []
    for name, up, who, state in rows(t.filter(pc.and_(pc.invert(accepted), pc.equal(t['rank'], 'species'))), 'scientificName', 'parentID', 'authorship', 'status'):
        if state != 'misapplied' and plain(name) in names:
            up = part.whole(up)[0]
            found.append((plain(name), again.get(up, up), who or '', state == 'synonym'))
    now = {i: plain(name) for i, name in rows(one_of(t.filter(accepted), 'ID', {x[1] for x in found}), 'ID', 'scientificName')}
    for name, i, *more in found:
        if i in now and now[i] != name:
            out[name].append((now[i], *more))
    return out


def authors_of(names):
    """Name of a species -> who gave it, for the Catalogue, whether the name is an accepted one there or an older one."""
    t, out = usages('col.zip', ['status', 'rank', 'scientificName', 'authorship']), collections.defaultdict(list)
    for name, who, state in rows(one_of(t.filter(pc.equal(t['rank'], 'species')), 'scientificName', names), 'scientificName', 'authorship', 'status'):
        if who and state != 'misapplied':
            out[name].append(who)
    return out


def accepted_authors(names):
    """Name -> who described the species that the Catalogue accepts under this name, for some names."""
    t, out = usages('col.zip', ['status', 'rank', 'scientificName', 'authorship']), collections.defaultdict(list)
    t = t.filter(pc.and_(pc.equal(t['rank'], 'species'), pc.is_in(t['status'], pa.array(sorted(ACCEPTED)))))
    t = t.filter(pc.or_(pc.is_in(t['scientificName'], pa.array(sorted(names), pa.string())), pc.match_substring(t['scientificName'], ' (')))       # with a subgenus
    for name, who in rows(t, 'scientificName', 'authorship'):
        if who and plain(name) in names:
            out[plain(name)].append(who)
    return out


def one_for_ncbi(names, others):
    """Pairs of names that are one organism for NCBI, if the second word is the same: (name, other name, the name that NCBI uses), and who gave the names, for
    NCBI. names, others: one name of each pair is in the first set, the other one in the second."""
    mine, theirs, used, whose = collections.defaultdict(set), collections.defaultdict(set), {}, collections.defaultdict(list)
    for entry, name, kind in ncbi_names():
        if kind == 'authority':
            name, who = described(name) or ('', '')
            if name in names or name in others:
                whose[name].append(who)             # many older names are only there together with their authors
        elif kind not in ('scientific name', 'synonym', 'equivalent name'):
            continue
        if name in names:
            mine[entry].add(name)
        if name in others:
            theirs[entry].add(name)
        if kind == 'scientific name':
            used[entry] = name
    second = lambda name: stem(name.split(' ')[1]) if name.count(' ') == 1 else name
    return sorted({(a, b, used.get(entry, '')) for entry, some in mine.items() for a in some for b in theirs.get(entry, ()) if a != b and second(a) == second(b)}), whose


def gbif_records(ids):
    """Number of a record in GBIF's list -> (name, author), for some numbers."""
    t = one_of(gbif(['id', 'canonical_name', 'scientific_name']), 'id', ids)
    return {i: (plain(name), written[len(name):].strip()) for i, name, written in rows(t, 'id', 'canonical_name', 'scientific_name') if name and written.startswith(name)}


def ncbi_records(ids):
    """Number of an entry in NCBI's database -> (its names of two words, name -> authors, has NCBI joined it with another entry?), for some numbers."""
    with open(raw('ncbi', 'merged.dmp'), encoding='utf8') as f:
        newer = {old: new.rstrip('\t|\n') for old, new in (line.split('\t|\t') for line in f) if old in ids}
    entry = {newer.get(i, i): (set(), collections.defaultdict(list)) for i in ids}
    for i, name, kind in ncbi_names():
        if i not in entry:
            continue
        if kind == 'authority':
            told = described(name)
            if told:
                entry[i][1][told[0]].append(told[1])
        elif kind in ('scientific name', 'synonym', 'equivalent name') and name.count(' ') == 1:
            entry[i][0].add(name)
    return {i: (*entry[newer.get(i, i)], i in newer) for i in ids}


def index_fungorum():
    """What Index Fungorum says about some of its records, see fetch.py: number -> (who gave the name, number of its first name, the name that is in use)."""
    with open(raw('index_fungorum.csv'), encoding='utf8', newline='') as f:
        return {r['record']: (r['author'], r['first'], plain(r['current'])) for r in csv.DictReader(f)}


def old_records():
    """Names with the people who gave them, from records that fetch.py has asked for one by one: GBIF has taken them out of its list, or they are fungi."""
    for file in ('gbif_records.csv', 'index_fungorum.csv'):
        with open(raw(file), encoding='utf8', newline='') as f:
            for r in csv.DictReader(f):
                if r['author']:
                    yield plain(r['name']), r['author'] + (f", {r['year']}" if r.get('year') else '')


def in_other_lists(names):
    """What two lists say about some names: the World Checklist of Vascular Plants, which has the authors of every name, and the extended release of the
    Catalogue. For each list: name -> (accepted name there, or the name itself if it is accepted, author, number of the accepted one there)."""
    t, extended, plants, now = usages('col_xr.zip', ['ID', 'parentID', 'status', 'rank', 'scientificName', 'authorship']), *(collections.defaultdict(list) for _ in range(2)), {}
    t = t.filter(pc.is_in(t['rank'], pa.array(SPECIES_RANKS)))
    accepted = pc.is_in(t['status'], pa.array(sorted(ACCEPTED)))
    part, species = parts_of(t, accepted), t.filter(pc.equal(t['rank'], 'species'))
    found = [(plain(name), i if state in ACCEPTED else part.whole(up)[0], who) for i, up, name, who, state in rows(species, 'ID', 'parentID', 'scientificName', 'authorship', 'status')
             if who and state != 'misapplied' and plain(name) in names]
    called = {i: plain(name) for i, name in rows(one_of(t.filter(accepted), 'ID', {i for _, i, _ in found}), 'ID', 'scientificName')}
    for name, i, who in found:
        if i in called:
            extended[name].append((called[i], who, i))
    with open(raw('wcvp', 'wcvp_names.csv'), encoding='utf8') as f:
        found = []
        for r in csv.DictReader(f, delimiter='|', quoting=csv.QUOTE_NONE):
            if r['taxon_status'] == 'Accepted':
                now[r['plant_name_id']] = ' '.join(plain(r['taxon_name']).split(' ')[:2])
            if r['taxon_rank'] == 'Species' and plain(r['taxon_name']) in names and r['taxon_authors']:
                found.append((plain(r['taxon_name']), r['accepted_plant_name_id'], r['taxon_authors']))
    for name, i, who in found:
        if i in now:
            plants[name].append((now[i], who, i))
    return plants, extended


def in_ncbi(names):
    """Older name -> the name that NCBI uses for it, for some names."""
    now, entry = {}, collections.defaultdict(set)
    for i, name, kind in ncbi_names():
        if kind == 'scientific name' and name.count(' ') == 1 and name[0].isupper():
            now[i] = name
        elif kind in ('synonym', 'equivalent name') and name in names:
            entry[name].add(i)
    found = {name: {now[i] for i in some if i in now} for name, some in entry.items()}
    log('NCBI: of', len(names), 'names', sum(map(bool, found.values())), 'are older names')
    return {name: some for name, some in found.items() if some}


def in_wikipedia():
    """Scientific name -> in how many languages Wikipedia has a page about the species that Wikidata gives this name."""
    links, out = collections.defaultdict(int), collections.defaultdict(int)
    for table in ('enwiki_ott.csv', 'enwiki_col.csv'):
        with open(raw('wikidata', table), encoding='utf8', newline='') as f:
            for r in csv.DictReader(f):
                links[r['i']] = max(links[r['i']], int(r['links'] or 0))
    with open(raw('items', 'name.csv'), encoding='utf8', newline='') as f:
        for i, name in csv.reader(f):
            if i in links:
                out[plain(name)] = max(out[plain(name)], links[i])
    return out


class Wikipedia:
    """Which names of species Wikipedia uses. called: scientific name -> pages about the species that Wikidata gives this name. titled: title, as a name -> pages."""
    def __init__(self, called={}, titled={}):
        self.called, self.titled = called, titled

    @classmethod
    def read(cls):
        called, titled, pages = collections.defaultdict(set), collections.defaultdict(set), set()
        for table in ('enwiki_ott.csv', 'enwiki_col.csv'):
            with open(raw('wikidata', table), encoding='utf8', newline='') as f:
                for r in csv.DictReader(f):
                    titled[plain(re.sub(r' \(.*', '', r['title']))].add(r['i'])
                    pages.add(r['i'])
        with open(raw('items', 'name.csv'), encoding='utf8', newline='') as f:
            for i, name in csv.reader(f):
                if i in pages:
                    called[plain(name)].add(i)
        return cls(dict(called), dict(titled))

    def pages(self, name):
        return {*self.called.get(name, ()), *self.titled.get(name, ())}

    def agrees(self, name, old):
        """Does it use the accepted name of a species, and not the older one? None if it does not tell: it has no page about the species, or one under each name,
        as if these were two species. Roselle has the page "Roselle (plant)" as Hibiscus sabdariffa, and there is a page "Sabdariffa gossypiifolia" as well."""
        mine, others = self.pages(name), self.pages(old)
        if not mine and not others or mine and others - mine:
            return None
        return old not in self.titled and (name in self.titled or name in self.called and old not in self.called)


# The World Flora Online as a source of the extended release. It has many old links that nobody has checked: it takes the blue fleabane, Erigeron acer, for an aster.
WORLD_FLORA = {'2004'}


def beyond(names, judge):
    """Tells a Judge what other lists say about the names of species and groups that the base release of the Catalogue does not know: its extended release,
    unless GBIF has the name as an older one of another species, and NCBI."""
    names = {name for name in names if not judge.knows(name) and name not in judge.groups and not judge.current(name)}
    listed, older, sources, gone = extended(names)
    says, left = in_gbif({*older, *(x for some in older.values() for x in some)}), 0
    for name, some in list(older.items()):
        x = next(iter(some))
        agree, other = says[name] & {x, *says[x]}, says[name] - {name}
        if len(some) == 1 and not agree and (sources[name] == WORLD_FLORA or other and stem(name.split(' ')[1]) != stem(x.split(' ')[1])):
            del older[name]
            left += 1
    log('not used, because GBIF does not agree', left)
    judge.learn(listed, older, gone)
    for name, now in in_ncbi(names - set(listed) - set(older)).items():
        older[name] = {x for n in now for x in judge.current(n) or (n,)} - {name}


class Catalogue:
    """The base release of the Catalogue of Life, which experts have put together. again: see status.catalogue_of_life()."""

    def __init__(self, again={}):
        t = usages('col.zip', ['ID', 'parentID', 'sourceID', 'status', 'scientificName', 'authorship', 'rank', 'notho', 'nameStatus', 'extinct', 'family', 'order', 'taxGroup', 'code'])
        small, accepted = pc.is_in(t['rank'], pa.array(SPECIES_RANKS)), pc.is_in(t['status'], pa.array(sorted(ACCEPTED)))
        self.groups = {i: (plain(name), rank, up, gone == 'true') for i, name, rank, up, gone in
                       rows(t.filter(pc.and_(accepted, pc.invert(small))), 'ID', 'scientificName', 'rank', 'parentID', 'extinct')}
        species = t.filter(pc.and_(accepted, pc.equal(t['rank'], 'species')))
        self.species = species.filter(pc.invert(pc.is_in(species['ID'], pa.array(list(again), pa.string()))))
        self.name, self.up, self.about, self.again = {}, {}, {}, again
        for i, name, up in rows(self.species, 'ID', 'scientificName', 'parentID'):
            self.name[i], self.up[i] = plain(name), up
        self.accepted = set(self.name.values())
        self.parts = {plain(name) for name, in rows(t.filter(pc.and_(accepted, pc.and_(small, pc.not_equal(t['rank'], 'species')))), 'scientificName')}
        # Other names. species: whose name it is. sure: is it surely this species? own: is it a name of the species itself, or only of a part of it?
        part, others, owner, self.shared = parts_of(t, accepted), [], {}, set()         # shared: names that stand for more than one accepted species

        def note(i, name, sure, own):
            others.append((i, name, sure, own))
            if owner.setdefault(name, i) != i:
                self.shared.add(name)
        self.twin, self.died_out = collections.defaultdict(list), set()         # what its second entry says about a species: another name, and that it is extinct
        for i, name, gone in rows(one_of(species, 'ID', again), 'ID', 'scientificName', 'extinct'):
            i, name = again[i], shown(name)
            if plain(name) != self.name[i]:
                note(i, plain(name), True, True)
                self.twin[i].append(name)
            if gone == 'true':
                self.died_out.add(i)
        for name, up, state in rows(t.filter(pc.and_(small, pc.is_in(t['status'], pa.array(sorted(SYNONYM))))), 'scientificName', 'parentID', 'status'):
            i, own = part.whole(up)
            note(again.get(i, i), plain(name), state == 'synonym', own)
        self.names = self.accepted | set(owner)
        # Carabus gemmifer mesites can be the species Carabus mesites elsewhere. Two animals of one genus cannot share the second or third word. Plants can.
        for i, name in rows(one_of(t.filter(pc.equal(t['code'], 'zoological')), 'ID', part), 'ID', 'scientificName'):
            words, (whole, own) = plain(name).split(' '), part.whole(i)
            short = f'{words[0]} {words[-1]}'
            if not own and short not in self.names:
                note(again.get(whole, whole), short, True, False)
        self.others = pa.table(list(map(pa.array, zip(*others))), names=['species', 'name', 'sure', 'own'])
        # Lists with more fossils than living species, such as the one of foraminifera. An open note there does not mean "living".
        count = collections.Counter((source, gone == 'true') for source, gone in rows(self.species, 'sourceID', 'extinct'))
        self.fossil_lists = {source for source, gone in count if gone and count[source, True] > count[source, False]}
        log('Catalogue of Life: species', len(self.name), 'groups', len(self.groups), 'lists with mostly fossils', len(self.fossil_lists))

    def details(self, some):
        """What the Catalogue says about some of its species, and their other names: surely this species, a part of it, or perhaps this species."""
        names = ('scientificName', 'authorship', 'parentID', 'status', 'notho', 'nameStatus', 'extinct', 'taxGroup', 'sourceID', 'family', 'order')
        self.about = {i: Species(*((x or '') for x in more)) for i, *more in rows(one_of(self.species, 'ID', some), 'ID', *names)}
        for i in self.died_out & self.about.keys():
            if not self.about[i].extinct:
                self.about[i] = self.about[i]._replace(extinct='true')
        self.older, self.within, self.unclear = (collections.defaultdict(list) for _ in range(3))
        for i, name, sure, own in rows(one_of(self.others, 'species', some), 'species', 'name', 'sure', 'own'):
            (self.unclear if not sure or name in self.shared else self.older if own else self.within)[i].append(name)

    def owners(self, names):
        """Older name -> the one species that it surely belongs to, for some names."""
        out = collections.defaultdict(set)
        for i, name, sure, own in rows(one_of(self.others, 'name', names), 'species', 'name', 'sure', 'own'):
            if sure and own and name not in self.shared:
                out[name].add(i)
        return {name: min(some) for name, some in out.items() if len(some) == 1}

    def orders(self):
        """Every accepted species with its order."""
        return ((self.name[i], order or '') for i, order in rows(self.species, 'ID', 'order'))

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


def without_author(here):
    """Names on the tree that may be a missing species under another genus or in another spelling, and no list tells who gave them: 'gbif' or 'if' -> the
    numbers of their records in GBIF or Index Fungorum. here: the ids on Open Tree's tree. For fetch.py."""
    tax, t = read_taxonomy(), usages('col.zip', ['ID', 'parentID', 'scientificName', 'rank', 'status', 'family', 'superfamily', 'order'])
    here = {o: tax[o][0] for o in here if o in tax and tax[o][1] == 'species' and tax[o][0].count(' ') == 1}
    names, known, missing, found, often = set(here.values()), set(), {}, set(), collections.Counter()
    for i, up, name, state, *around, order in rows(t.filter(pc.equal(t['rank'], 'species')), 'ID', 'parentID', 'scientificName', 'status', 'family', 'superfamily', 'order'):
        name = plain(name)
        known.add(name)
        if state in ACCEPTED and name.count(' ') == 1:
            often[order, stem(name.split(' ')[1])] += 1
        if name in names:
            found.add(i if state in ACCEPTED else up)
        elif state == 'accepted' and name.count(' ') == 1:
            missing[i] = name, {*around, order} - {None}
    missing = [(name, stem(name.split(' ')[1]), around) for i, (name, around) in missing.items() if i not in found]
    nearly_all, homes = Nearly({name for name, *_ in missing}), {(group, word) for name, word, around in missing for group in around if often[group, word] < 2}

    def near(o, name):
        word = stem(name.split(' ')[1])
        while o in tax:
            if tax[o][1] in ('family', 'superfamily', 'order') and (tax[o][0], word) in homes:
                return True
            o = tax[o][4]
        return bool(nearly_all.like(name))
    maybe, told = {o: name for o, name in here.items() if name not in known and near(o, name)}, set()
    for t in (usages('col_xr.zip', ['scientificName', 'authorship']), gbif(['canonical_name', 'authorship', 'bracket_authorship']).rename_columns(['scientificName', 'authorship', 'first'])):
        t = one_of(t, 'scientificName', set(maybe.values()))
        told.update(name for name, *who in rows(t, *t.column_names) if any(who))
    numbers = {i for some in numbers_elsewhere({o for o, name in maybe.items() if name not in told}).values() for i in some}
    return {site: {int(i.split(':')[1]) for i in numbers if re.fullmatch(site + r':\d+', i)} for site in ('gbif', 'if')}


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
    part = parts_of(t, pc.is_in(t['status'], pa.array(sorted(ACCEPTED))))
    for up, name in rows(t.filter(pc.is_in(t['status'], pa.array(sorted(SYNONYM)))), 'parentID', 'scientificName'):
        if plain(name) in unknown and part.whole(up)[0] in missing:
            links[part.whole(up)[0]].setdefault(plain(name), 'extended release')
    for name, author in rows(t.filter(pc.equal(t['rank'], 'species')), 'scientificName', 'authorship'):
        if author and plain(name) in unknown:
            authors[plain(name)].append(author)
    log('extended release read: links for', len(links), 'species, authors for', len(authors), 'names, died out', len(gone))

    # GBIF's backbone.
    t = gbif(['id', 'status', 'class', 'family', 'species', 'rank', 'canonical_name', 'authorship', 'year', 'bracket_authorship', 'bracket_year'])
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
    for name, author in old_records():
        if name in unknown:
            authors[name].append(author)
    log('with single records: authors for', len(authors), 'names')

    # NCBI: authors, and names of one entry.
    here, there = collections.defaultdict(set), collections.defaultdict(set)
    for entry, name, kind in ncbi_names():
        if kind == 'authority':
            told = described(name)
            if told and told[0] in unknown:
                authors[told[0]].append(told[1])
        elif kind in ('scientific name', 'synonym', 'equivalent name'):
            if name in unknown:
                here[entry].add(name)
            elif name in ids:
                there[entry] |= ids[name]
    for entry, names in here.items():
        for i in there.get(entry, ()):
            for name in names:
                links[i].setdefault(name, 'NCBI')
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


def wikidata_links(missing, unknown, cat, tax, same, links):
    """An entry of Wikidata can have two numbers: the one of a missing species in the Catalogue, and the one of a name that only the tree has. Then these are one
    species, such as Maghrebotrogus altifrons and Amphimallon altifrons. Some numbers there are wrong, so the second word has to be the same, or nearly the same
    in the same genus."""
    read = lambda file, number: pa.csv.read_csv(raw('items', file), convert_options=pa.csv.ConvertOptions(column_types={'i': pa.string(), number: pa.string()}))
    entries, before = collections.defaultdict(list), len(links)
    for entry, i in rows(one_of(read('col.csv', 'id'), 'id', missing), 'i', 'id'):
        entries[entry].append(i)
    for entry, o in rows(one_of(read('ott.csv', 'ott'), 'i', entries), 'i', 'ott'):
        o = int(o) if o.isdigit() else 0
        o = same.get(o, o)
        name = tax[o][0] if o in tax else ''
        if name in unknown:
            for i in entries[entry]:
                (genus, word), (genus2, word2) = name.split(' '), cat.name[i].split(' ')
                if stem(word) == stem(word2) or genus == genus2 and nearly(word, word2):
                    links[i].setdefault(name, 'Wikidata')
    log('with the numbers in Wikidata: links for', len(links), 'species, before', before)
