"""Which species does a name on the tree stand for? For living.py.

Two people can give the same name to different species, and later one of the two gets another name. Then the Catalogue of Life has this name as an older one of
a species, while the tree means another one with it. "Ploceus superciliosus" was the first name of the white-browed sparrow-weaver, and another author gave it
to the compact weaver. These things tell which species the tree has, from strong to weak:

1. The other names that NCBI, the DNA database, gives for the same entry.
2. The number of its record in Index Fungorum or the World Register of Marine Species, if the Catalogue has the same record.
3. What Index Fungorum says about its record, if the Catalogue has the name from another one: which name is in use now.
4. Who gave the name, in the record of GBIF or Index Fungorum that Open Tree has it from, compared with the author that the Catalogue gives.
5. Who gave it, as NCBI writes. If several people gave a name, NCBI has the wrong one in about one of ten cases.

If the author is another one than in the Catalogue, then other lists may know what this author meant: another species, or one of its own. If no list knows it,
then the name is taken as the Catalogue has it, because GBIF and Index Fungorum keep many old names that nobody uses. If only NCBI has another author, then
this counts only if a list accepts the name by that author, or if the genus has changed and nothing else. What no list can tell is in curated/namesakes.csv.
Most of its rows come from the DNA records themselves: who sent them in, for which study, from which country, and whose name it is. Some names there are the
accepted ones of another species: "Astyanax multidens" is the fish of Eigenmann on the tree, now Makunaima multidens, and Pearson gave this name to another.
"""
import collections
import re

from common import curated, log
from doubles import OTHER, compare, one_author, one_species, sound
from lists import accepted_authors, gbif_records, in_other_lists, index_fungorum, ncbi_records, older_names, one_for_ncbi
from status import plain

CROSS = ' × '


def fitting(rows, authors):
    """The species that these authors meant. rows: (species, author, ...) for each one that got the name. If several fit, then the closest match counts: the
    same people first described it, then the same words, then the same year as well."""
    authors = [re.split(r',? (?:non|nec|not) ', a)[0] for a in authors]
    alike = lambda without: lambda a, b: re.sub(without, '', a) == re.sub(without, '', b)
    fit = {x for x, who, *_ in rows if who and any(one_species(a, who) for a in authors)}
    for same in (lambda a, b: compare(a, b) not in (None, OTHER), alike(r'[\W\d]'), alike(r'\W')):
        if len(fit) > 1:
            fit = {x for x, who, *_ in rows if x in fit and any(same(a, who) for a in authors)} or fit
    return fit


def stands_for(name, rows, record=(), ncbi=(), known=(), others=lambda authors: ()):
    """The species that an entry with this name stands for, '' if it is none of those that the Catalogue knows, or None if nothing tells. And what tells it:
    NCBI, the author, other lists, or nothing but the name.

    rows: (accepted name, author, is the Catalogue sure?) for each species that has this name as an older one. record, ncbi: who gave the name of this entry,
    in the record that it comes from, and for NCBI. known: accepted species that NCBI's other names of the entry lead to. others: asks other lists what these
    authors meant, see Evidence.others()."""
    fit, known = {x for x, *_ in rows}, set(known)
    same_word = lambda some: {x for x in some if sound(x.split(' ')[-1]) == sound(name.split(' ')[-1])}
    strange = lambda authors: bool(authors) and all(one_species(a, who) is False and compare(a, who) in (None, OTHER) for a in authors for _, who, *_ in rows)
    mine, theirs, near = fitting(rows, record), fitting(rows, ncbi), same_word(known - fit) if not known & fit else set()
    if len(near) == 1 and (strange(record) or strange(ncbi)):
        return near.pop(), 'NCBI'
    some = fit
    for told in (mine & theirs, known, mine, theirs, {x for x, _, sure in rows if sure}):
        some = some & told or some
    if len(some) == 1 and (mine or theirs or known & fit):
        return (next(iter(some)), 'NCBI' if some & known else 'author')
    if len(near) == 1 and not same_word(fit):
        return near.pop(), 'NCBI'
    sure = strange(record)
    if strange(ncbi) and (sure or not record) or sure and not ncbi:
        for meant, same, apart in others(record if sure else ncbi):
            if same:
                return (same.pop(), 'other lists') if len(same) == 1 else (None, '')
            if name in meant:
                alike = same_word(fit) - apart          # only the genus has changed, and a list has the author wrong
                return ('', 'other lists') if not alike else (alike.pop(), 'other lists') if len(alike) == 1 else (None, '')
            if len(meant) == 1 and (sure or same_word(meant) and not same_word(fit)):
                return meant.pop(), 'other lists'
    return (fit.pop(), '') if len(fit) == 1 else (known.pop(), 'NCBI') if len(known) == 1 else (None, '')


def accepted(judge, name, numbers=(), told=None, how=''):
    """(accepted name that a name on the tree stands for, is it proven by the number of its record, or 'by hand'?) The name is '' if it is a species that the
    Catalogue does not know, and None if nothing tells. numbers: of its records in other lists. told, how: what stands_for() says, and what tells it."""
    found = {judge.numbers[x][0] for x in numbers if x in judge.numbers}
    if how == 'by hand':
        return told, how
    if judge.knows(name):
        return name, name in found
    if how == 'NCBI':
        return told, told in found
    if len(found) == 1:
        return found.pop(), True
    now = (told,) if told or how else judge.current(name)
    return (next(iter(now)), False) if len(now) == 1 else (None, False)


class Evidence:
    """What lists say about the names of some entries. called: id -> name. numbers: id -> numbers of its records in other lists. judge: see status.py"""

    def __init__(self, called, numbers, judge):
        self.called, self.judge, self.lists = called, judge, None
        ids = lambda o, start: [x[len(start):] for x in numbers.get(o, ()) if x.startswith(start)]
        self.rows = older_names(set(called.values()), judge.again)
        gbif = gbif_records({i for o in called for i in ids(o, 'gbif:')})
        ncbi = ncbi_records({i for o in called for i in ids(o, 'ncbi:')})
        # A record can have another name by now. Then its author tells nothing about the name here.
        self.record = {o: [gbif[i][1] for i in ids(o, 'gbif:') if gbif.get(i, ('',))[0] == name and gbif[i][1]] for o, name in called.items()}
        self.ncbi = {o: [who for i in ids(o, 'ncbi:') for who in ncbi[i][1].get(name, ())] for o, name in called.items()}
        self.known = {o: {y for i in ids(o, 'ncbi:') for x in ncbi[i][0] - {name} for y in self.now(x)} for o, name in called.items()}
        # If a name is an older one now, NCBI joins its entry with the one of the accepted name. If two species had this name, then it often takes the wrong one.
        for o in called:
            if any(ncbi[i][2] for i in ids(o, 'ncbi:')):
                rows = self.rows.get(called[o], ())
                self.ncbi[o], self.known[o] = [], self.known[o] - {x for x, *_ in rows} if not fitting(rows, self.record[o]) else set()
        self.in_use, fungi = {}, index_fungorum()           # what Index Fungorum says: the accepted species, or '' if it is one that the Catalogue does not have
        for o, name in called.items():
            for who, first, now in (fungi[i] for i in ids(o, 'if:') if i in fungi and f'if:{i}' not in judge.numbers):
                self.record[o] = self.record[o] or [who] * bool(who)
                x = judge.numbers.get(f'if:{first}', ('',))[0]
                if now or x:
                    self.in_use[o] = next(iter(self.now(now)), x) if now != name else ''

    def now(self, name):
        """The accepted species that a name leads to, if that is only one."""
        some = (name,) if name in self.judge.col else self.judge.older.get(name, ())
        return some if len(some) == 1 else ()

    def others(self, name, authors):
        """What other lists have under a name. For each list: the accepted names of what these authors meant, or the name itself if it is an accepted one there,
        those species of the Catalogue with this older name that are the same for the list, and those that it has as other species."""
        for some in self.lists:
            found = lambda by: {i: x for x, who, i in some.get(name, ()) if any(one_species(a, who) for a in by)}
            mine, theirs = found(authors), {x: found([who]) for x, who, *_ in self.rows[name] if who}
            same = {x for x, there in theirs.items() if there.keys() & mine.keys()}
            yield {y for x in mine.values() for y in ((x,) if x == name else self.now(x) or (x,))}, same, {x for x, there in theirs.items() if there} - same

    def __call__(self, o, others=None):
        name = self.called[o]
        if o in self.in_use and not self.known[o]:
            return self.in_use[o], 'Index Fungorum'
        return stands_for(name, self.rows[name], self.record[o], self.ncbi[o], self.known[o], others or (lambda authors: self.others(name, authors)))


def crosses():
    """The entries that are a cross between two species, although lists have them as a species."""
    return {int(r['id']) for r in curated('namesakes.csv') if CROSS in r['stands_for']}


def twice(species, tax, judge, stands, numbers):
    """Species that the tree has twice although the Catalogue does not say so, because it accepts both names, or does not know one of them: the orange footman, a
    moth, is there as Eilema sororcula and as Eilema sororculum. NCBI has both as names of one organism, and the same author gave the second word. Without the
    author this is not enough: NCBI mixes up some species with the same name, and an entry of the tree that comes from another list can mean another one.
    stands, numbers: see meant(). Returns id -> (name that it stands for, False)."""
    ids, now, settled = collections.defaultdict(list), {}, {int(r['id']) for r in curated('namesakes.csv')}
    for o in species:
        name, x = plain(tax[o][0]), stands.get(o, (None,))[0]           # '' means a species that the Catalogue does not know
        if name.count(' ') == 1 and o not in settled and (x is None or x and sound(x.split(' ')[1]) == sound(name.split(' ')[1])):
            ids[name].append(o)
            now[name] = x or name
    pairs, whose = one_for_ncbi(ids.keys(), ids.keys())
    authors = accepted_authors({now[name] for a, b, _ in pairs for name in (a, b)})
    told = lambda name: authors.get(now[name], ()) if now[name] in judge.col else whose[name]           # NCBI can mean another species by an accepted name
    one, used = {}, {u for *_, u in pairs}              # one: name -> all names of its species
    for a, b, _ in pairs:
        if one.get(a) is not one.get(b, 0) and one_author(told(a), told(b)):
            some = one.get(a, {a}) | one.get(b, {b})
            one.update((name, some) for name in some)
    of = lambda o, start: [x[len(start):] for x in numbers.get(o, ()) if x.startswith(start)]
    records, out, others = gbif_records({i for name in one for o in ids[name] if not of(o, 'ncbi:') for i in of(o, 'gbif:')}), {}, []
    for name, some in one.items():
        # The accepted one stays, or one that stands for an accepted one, or else the one that NCBI uses.
        stays = max(some, key=lambda x: (x in judge.col, now[x] in judge.col, x in used, x))
        for o in ids[name] if now[name] == name != now[stays] else ():
            mine = [records[i][1] for i in of(o, 'gbif:') if records.get(i, ('',))[0] == name and records[i][1]]
            if mine and not one_author(mine, told(stays)):
                others.append((name, *mine, now[stays], *told(stays)))
            else:
                out[o] = now[stays], False
    log('on the tree twice, by the names that NCBI has', len(out), [(tax[o][0], x) for o, (x, _) in list(out.items())[:8]])
    log('another species with this name', len(others), others[:8])
    return out


def meant(species, tax, judge, numbers):
    """What the names of species on the tree stand for: id -> see accepted(). species: ids. numbers: id -> numbers of their records in other lists."""
    called = {o: plain(tax[o][0]) for o in species}
    asked = {o: name for o, name in called.items() if not judge.knows(name) and (name in judge.older or name in judge.unclear)}
    says, left = Evidence(asked, numbers, judge), []
    asked = [o for o in asked if asked[o] in says.rows]
    told = {o: says(o, lambda authors: left.append(o) or ()) for o in asked}
    says.lists = in_other_lists({called[o] for o in left})
    told.update((o, says(o)) for o in left)
    for r in curated('namesakes.csv'):
        o = int(r['id'])
        some = [x for x in r['stands_for'].split(CROSS) if x]
        if called.get(o) != r['name'] or any(x not in judge.col or x == r['name'] for x in some) or not some and r['name'] in judge.col:
            raise SystemExit(f"namesakes.csv: {o} {r['name']} does not fit")
        told[o] = some[0] if len(some) == 1 else '', 'by hand'
    out = {o: accepted(judge, name, numbers.get(o, ()), *told.get(o, ())) for o, name in called.items()}

    def kind(x, name, how):
        if not x:
            return 'nothing tells' if x is None else f'a species of its own: {how}'
        return 'as the name alone tells' if {x} == set(judge.current(name)) else f'one of several: {how}' if x in {y for y, *_ in says.rows.get(name, ())} else f'another species: {how}'
    log('older names on the tree', len(asked), 'named by somebody else than in the Catalogue', len(left), 'proven by a number', sum(out[o][1] is True for o in asked))
    log('what they stand for', dict(collections.Counter(kind(out[o][0], called[o], 'the number' if out[o][1] is True else told[o][1]) for o in told)))
    return out
