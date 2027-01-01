"""Decide whether a species is alive or extinct by weighing several databases.

Why this is needed: Open Tree is meant to hold living species, but it carries about 19,000 fossil species that arrived
through GBIF without an "extinct" mark, and it marks some living species (people included) as extinct. No single
database is right about all of them, so each one votes. Hand-checked answers in curated/alive_or_extinct.csv come first.
"""
import csv
import io
import os
import re
import zipfile

import pandas as pd

import doubles
from common import CURATED, WORK, curated, load, raw, save
from doubles import NOT_A_NAME, one_species, stem, twice_accepted

LIVING_STATUS = {'Q211005', 'Q719675', 'Q278113', 'Q96377276', 'Q219127', 'Q3245245', 'Q239509'}  # IUCN: LC NT VU EN CR DD EW
EXTINCT_STATUS = 'Q237350'
GOOD_NAME = ['recombined as', 'corrected to', 'reassigned as']   # same species under a newer name, not a merged one


CROSS = re.compile(r'^(?:× ?|[xX] )(?=[A-Z])|(?<= )(?:× ?|x )(?=[a-zäëöü])')        # the sign of a cross between two species: Citrus × aurantium


def shown(name):
    """Genus species, without the subgenus that some lists put between them in brackets."""
    return re.sub(r' \([^)]*\)', '', name)


def plain(name):
    """The same without the sign of a cross, for comparing: many lists leave it out."""
    return CROSS.sub('', shown(name))


BELOW = re.compile(r' (?:subsp\.|ssp\.|var\.|subvar\.|f\.|subf\.|forma) (?=[a-z])')


def bare(name):
    """A plain name without the word for its rank: "Ulmus changii var. kunmingensis" is "Ulmus changii kunmingensis"."""
    return BELOW.sub(' ', plain(name))


def spelling(name):
    """Genus and the stem of the second word: Latin endings vary between lists (Mochlus somalicum, Mochlus somalicus)."""
    genus, _, second = name.partition(' ')
    return genus + ' ' + stem(second)


PARTS = {'subspecies', 'variety', 'form', 'infraspecific name'}        # what an accepted species can consist of in the Catalogue of Life
RECORD = re.compile(r'RecordID=(\d+)|aphia\.php\?p=taxdetails&(?:amp;)?id=(\d+)')


def record(link):
    """The number of a name in Index Fungorum or in the World Register of Marine Species, as Open Tree writes it, from the address of its page there."""
    m = RECORD.search(link)
    return '' if not m else f'if:{m[1]}' if m[1] else f'worms:{m[2]}'


class Parts(dict):
    """Id of a subspecies, variety or form -> (id of what it is a part of, its name)."""

    def whole(self, key):
        """The species around it, and whether the part has the name of the species itself: Panthera leo leo."""
        own = True
        while key in self:
            key, name = self[key][:2]
            words = name.split(' ')
            own = own and words[-1] == words[min(1, len(words) - 1)]
        return key, own


def accepted_twice(species, others, two=()):
    """See doubles.twice_accepted(). species: id -> (name, author, accepted for sure?, id of its first name, ...) for each accepted species.
    others: (id, id of the species that it belongs to, name, author) for the other names, and for subspecies.
    two: pairs of names that are two species, settled by hand. The Catalogue has a few links to a wrong first name."""
    first = {x[3] for x in species.values()} - {''}
    names = {i: (n, who) for i, _, n, who in others if i in first}
    names.update((i, species[i][:2]) for i in first if i in species)
    alone, older = {i for i, x in species.items() if x[3] not in names and x[1].lstrip()[:1] == '('}, {}
    for _, i, n, who in others:
        if i in alone:
            older.setdefault(i, []).append((n, who))
    again = twice_accepted({i: x[:4] for i, x in species.items()}, names, older)
    return {i: stays for i, stays in again.items() if not {(species[i][0], species[stays][0]), (species[stays][0], species[i][0])} & set(two)}


def catalogue_of_life():
    """What the Catalogue of Life says about the names of species:
    col      accepted name -> 'extinct', 'living' or 'unknown'
    older    older name -> the accepted names that it stands for. The older name of a subspecies, variety or form stands for its species
    parts    those of them that stand for a part of the species only
    unclear  name that several authors gave to different species -> (accepted name, author) for each of them. Only for names without a sure meaning
    lower    older name of a species, as a part of another one -> accepted name: "Canis lupus familiaris" -> Canis familiaris
    stems    accepted name without its Latin ending -> accepted name, if there is only one
    inner    the same for the subspecies of animals: "Carabus mesit" -> Carabus gemmifer, because of Carabus gemmifer mesites
    numbers  record number in another list, such as "worms:137209" -> (accepted name, does it stand for a part only?)
    fungi    names with a record number in Index Fungorum
    crosses  accepted name of a cross between two species -> the same with the sign of a cross
    groups   name of a genus or larger group -> its accepted name
    gone     genera and larger groups that died out
    authors  name that the fossil database has as well -> (accepted name that it stands for, author) for each species that got this name
    again    id of an entry for a species that has another one as well -> id of the one that counts. The name of the first is an older name here"""
    done = os.path.join(WORK, 'catalogue_of_life.pkl')
    if os.path.exists(done) and os.path.getmtime(done) > max(map(os.path.getmtime, (raw('col.zip'), raw('pbdb_taxa.csv'), os.path.join(CURATED, 'one_or_two.csv'), __file__, doubles.__file__))):
        return load('catalogue_of_life')
    fossil = {plain(x) for x in pd.read_csv(raw('pbdb_taxa.csv'), usecols=['taxon_name'], dtype=str).taxon_name}
    col, by_id, part, older, doubtful, records, fungi, larger, former, crosses, below, fate, given = {}, {}, Parts(), [], [], [], set(), {}, [], [], [], {}, []
    species, others = {}, []            # others: what is not an accepted species, such as older names
    with zipfile.ZipFile(raw('col.zip')) as z, io.TextIOWrapper(z.open('NameUsage.tsv'), encoding='utf8', newline='\n') as f:
        head = [h.split(':')[-1] for h in f.readline().rstrip('\n').split('\t')]
        key, up, name, author, rank, state, extinct, code, link, first = (head.index(k) for k in ('ID', 'parentID', 'scientificName', 'authorship', 'rank', 'status', 'extinct', 'code', 'link', 'basionymID'))
        word = {'true': 'extinct', 'false': 'living', '': 'unknown'}
        for line in f:
            c = line.rstrip('\n').split('\t')
            n, accepted, number = plain(c[name]), c[state] in ('accepted', 'provisionally accepted'), record(c[link])
            if c[rank] != 'species' and c[rank] not in PARTS:
                if accepted:
                    larger[c[key]] = n
                    fate.setdefault(n, set()).add(c[extinct])
                elif c[state] == 'synonym':
                    former.append((n, c[up]))
                continue
            if number and c[state] != 'misapplied':
                records.append((number, c[key] if accepted else c[up], c[state] == 'ambiguous synonym'))
            if c[rank] != 'species' or not accepted:
                others.append((c[key], c[up], n, c[author]))
            if c[rank] != 'species':
                if accepted:
                    part[c[key]] = c[up], n, c[code] == 'zoological', word[c[extinct]]
                elif c[state] == 'synonym':
                    below.append((bare(n), c[up]))
                continue
            if number.startswith('if:'):
                fungi.add(n)
            if n in fossil:
                given.append((n, c[key] if accepted else c[up], c[author]))
            if accepted and CROSS.search(c[name]):
                crosses.append((c[key], n, shown(c[name]), word[c[extinct]]))
            elif accepted:
                species[c[key]] = n, c[author], c[state] == 'accepted', c[first], word[c[extinct]]
            else:
                (older if c[state] == 'synonym' else doubtful).append((n, c[up], c[author] if c[state] == 'ambiguous synonym' else None))

    again = accepted_twice(species, others, {(r['name'], r['here']) for r in curated('one_or_two.csv') if r['species'] == 'two'})
    told = {again[i]: x[4] for i, x in species.items() if i in again and x[4] != 'unknown'}
    for i, (n, *_, state) in species.items():
        if i not in again:
            state = told.get(i, state) if state == 'unknown' else state
            col[n] = state if col.get(n, state) == state else 'unknown'         # two species with one name that disagree
        by_id[i] = species[again.get(i, i)][0]
    older += [(species[i][0], i, None) for i in again]
    del species, others
    crosses = [x for x in crosses if x[1] not in col]           # Draba × incerta is not the species Draba incerta
    col.update((n, state) for _, n, _, state in crosses)
    by_id.update((k, n) for k, n, *_ in crosses)
    inner = {}
    for k, (_, n, animal, state) in part.items():
        words, (species, own) = n.split(' '), part.whole(k)
        if species not in by_id:            # the Catalogue has about 240 species only through their subspecies
            col.setdefault(' '.join(words[:2]), state)
        elif animal and not own:            # two animals of one genus cannot share the second or third word. Plants can
            inner.setdefault(spelling(f'{words[0]} {words[-1]}'), set()).add(by_id[species])
    names, sure, unclear = {}, {x[0] for x in older}, {}
    for n, k, author in older + doubtful:
        species, own = part.whole(k)
        if species in by_id and by_id[species] != n and n not in col:
            if n in sure:           # a name can be a sure one for a species and a doubtful one for another
                names.setdefault(n, {}).setdefault(by_id[species], []).append(own)
            elif author is not None:
                unclear.setdefault(n, set()).add((by_id[species], author))
    stems = {}
    for n in col:
        stems.setdefault(spelling(n), []).append(n)
    numbers, several = {}, {spelling(x[0]) for x in doubtful}
    for number, k, doubt in sorted(records, key=lambda x: x[2]):            # a record stands for what it surely is, or else for the only species that it may be
        species, own = part.whole(k)
        if species in by_id and (not doubt or number not in numbers or numbers[number][2]):
            found = by_id[species], not own, doubt
            numbers[number] = found if numbers.get(number, found)[0] == found[0] else ('', False, doubt)
    numbers = {number: x[:2] for number, x in numbers.items() if x[0]}
    groups = {n: larger[k] for n, k in former if k in larger}
    groups.update((n, n) for n in larger.values())
    authors = {}
    for n, k, who in given:
        species = part.whole(k)[0]
        if species in by_id:
            authors.setdefault(n, []).append((by_id[species], who))
    lower, parts = {}, {bare(x[1]) for x in part.values()}
    for n, k in below:
        if k in by_id and n not in parts and ' '.join(n.split(' ')[:2]) != by_id[k]:
            lower.setdefault(n, set()).add(by_id[k])
    out = dict(col=col, groups=groups, older={n: set(some) for n, some in names.items()}, parts={n for n, some in names.items() if not any(map(any, some.values()))},
               stems={k: some[0] for k, some in stems.items() if len(some) == 1},
               inner={k: some.pop() for k, some in inner.items() if len(some) == 1 and k not in several}, numbers=numbers, fungi=fungi,
               crosses={n: written for _, n, written, _ in crosses}, unclear=unclear, lower={n: some.pop() for n, some in lower.items() if len(some) == 1},
               gone={n for n, some in fate.items() if some == {'true'}}, authors=authors, again=again)
    save('catalogue_of_life', out)
    return out


PART_OF = {'ssp.', 'subsp.', 'var.', 'f.', 'forma'}


def without_author(name):
    """"Genus species", or "Genus species part" for a subspecies or variety, from a name together with its authors."""
    words = plain(name).split()
    part = next((words[i + 1] for i in range(2, len(words) - 1) if words[i] in PART_OF), None)
    if not part and len(words) > 2 and re.fullmatch('[a-zë-]{4,}', words[2]) and words[2] not in NOT_A_NAME:
        part = words[2]
    return ' '.join(words[:2] + [part] * bool(part))


def red_list(accepted, current):
    """What the IUCN Red List says: name of a species -> {'living'} or {'extinct'}. What it calls extinct died out after the year 1500. The older names that it
    gives for a species count as well, unless the Catalogue of Life has another species with this name (accepted: its names). So does the name that the
    Catalogue has for one of its species (current), if only the genus or the spelling differs: Leptoxis foremanii is Leptoxis foremani. If the second word
    differs, then the Catalogue may count an extinct species as a part of a living one, such as the small emu Dromaius minor. For names that the Red List does
    not know, Wikidata counts, which has copies of earlier versions."""
    state, second, out, older, renamed, copied = {}, {}, {}, {}, {}, {}
    with zipfile.ZipFile(raw('iucn.zip')) as z:
        rows = lambda file: (line.rstrip('\n').split('\t') for line in io.TextIOWrapper(z.open(file), encoding='utf8', newline='\n'))
        for c in rows('distribution.txt'):
            if c[2] == 'Global':
                state[c[0]] = 'extinct' if c[5] == 'Extinct' else 'living'
        for c in rows('taxon.txt'):
            if c[12] == 'accepted':
                out.setdefault(plain(' '.join(filter(None, (c[7], c[8], c[11])))), set()).add(state[c[13]])
                second[c[13]] = stem(c[8])
            else:
                older.setdefault(without_author(c[1]), set()).add(c[13])
    older = {name: {state[i] for i in some} for name, some in older.items()
             if name not in accepted or all(stem(name.split(' ')[1]) == second[i] for i in some)}            # the same species in another genus
    for name, said in out.items():
        for now in current(name) if name.count(' ') == 1 else ():
            if stem(now.split(' ')[1]) == stem(name.split(' ')[1]):
                renamed.setdefault(now, set()).update(said)
    with open(raw('wikidata', 'iucn.csv'), encoding='utf8') as f:
        for r in csv.DictReader(f):
            q = (r['st'] or '').rsplit('/', 1)[-1]
            w = 'living' if q in LIVING_STATUS else 'extinct' if q == EXTINCT_STATUS else None
            if w:
                copied.setdefault(plain(r['name']), set()).add(w)
    return {**copied, **renamed, **older, **out}


UNKNOWN = None, None, False


class Judge:
    def __init__(self, pbdb):
        """pbdb: species name -> (flag, youngest possible age, is it a land vertebrate, author), and older name -> the same"""
        self.pbdb, self.pbdb_older = pbdb
        self.__dict__.update(catalogue_of_life())
        self.listed, self.more = {}, {}
        self.iucn = red_list(self.col, self.current)
        with open(raw('wikidata', 'fossil.csv'), encoding='utf8') as f:
            self.fossil = {r['name'] for r in csv.DictReader(f)}
        self.hand = {r['name']: r['status'] for r in curated('alive_or_extinct.csv')}
        self.seen = {r['name'] for r in curated('seen_alive.csv')}
        self.look_up_fossils()

    def look_up_fossils(self):
        """former: species of the Catalogue -> what the fossil database says about it under older names."""
        self.former = {}
        for name in self.pbdb:
            now = self.newer(name)
            if now:
                self.former.setdefault(now, []).append(self.pbdb[name][:3])

    def newer(self, name):
        """The accepted name of a species that the fossil database has under an older one: Aspitrigla cuculus is the red gurnard, Chelidonichthys cuculus.
        Two people can give the same name to different species, so the author must be the same as well. A fossil that the hand table calls extinct stays a
        species of its own: a study has shown that it is not the living one."""
        if self.hand.get(name) == 'extinct':
            return None
        found = {now for now, who in self.authors.get(name, ()) if one_species(self.pbdb[name][3], who)} if name not in self.col else ()
        return next(iter(found)) if len(found) == 1 else None

    def namesake(self, name):
        """Do two organisms have this name, the fossil one that the database knows and another one in the Catalogue, which other people named? Only if the fossil
        one was gone before the Pliocene. If it was not, then it is much more likely that the fossil database has a wrong author."""
        if name in self.hand:
            return self.hand[name] == 'both'
        flag, last, _, mine = self.pbdb.get(name, (None, None, False, ''))
        if flag in (None, 'extant') or (last or 0) <= 5.333:
            return False
        told = {(now == name, one_species(mine, who)) for now, who in self.authors.get(name, ())}
        if self.col.get(name) != 'extinct' and {(True, True), (True, False)} <= told:           # the Catalogue has both of them
            return True
        return bool(told) and all(same is False for _, same in told)

    def record(self, name):
        """What the fossil database says about a species of the Catalogue: (flag, youngest possible age, is it a land vertebrate?). If it only has older names
        of this species, then "extinct" counts only for what was gone before the Pliocene: nobody has told the database that the species is another one now."""
        if name in self.pbdb and not self.namesake(name):
            return self.pbdb[name][:3]
        some = self.former.get(name, ())
        if any(x[0] == 'extant' for x in some):
            return 'extant', None, False
        return ('extinct', None, False) if some and all(x[0] == 'extinct' and (x[1] or 0) > 5.333 for x in some) else UNKNOWN

    def learn(self, listed, more, gone):
        """What other lists say, see lists.beyond(), about names that the Catalogue of Life does not know: accepted name -> is it extinct?, older name ->
        accepted names. gone: names of genera and larger groups that died out."""
        self.listed, self.more, self.gone = listed, more, self.gone | gone

    def red(self, name):
        """What the Red List says about a species, under this name or else under the accepted one: a set of 'living' and 'extinct'."""
        if name in self.iucn:
            return self.iucn[name]
        now = self.current(name) if name not in self.pbdb else ()
        return self.iucn.get(next(iter(now)), set()) if len(now) == 1 else set()

    def knows(self, name):
        """Does a list have it as the name of a species?"""
        return name in self.hand or name in self.col or name in self.listed

    def current(self, name):
        """Accepted names for an older name or another spelling."""
        if name in self.col:
            return ()
        now = self.older.get(name)
        if now:
            return now
        same = self.stems.get(spelling(name)) or self.inner.get(spelling(name))
        return (same,) if same else self.more.get(name, ())

    def only_part(self, name):
        """Does the older name stand for a part of the species only, such as a subspecies?"""
        return name in self.parts or name not in self.older and spelling(name) not in self.stems and spelling(name) in self.inner

    def __call__(self, name, has_dna=False, ott_extinct=False):
        """Returns ('extinct' or 'living', reason)."""
        if name in self.hand:
            return 'living' if self.hand[name] == 'both' else self.hand[name], 'checked by hand'
        flag, last, tetrapod = self.record(name)
        col, iucn = self.col.get(name), self.red(name)
        if iucn == {'extinct'}:
            return 'extinct', 'IUCN'
        if 'living' in iucn:
            return 'living', 'IUCN'
        if name in self.seen:
            return 'living', 'seen alive'
        old = last is not None and last > 5.333      # last fossil from before the Pliocene
        if col == 'extinct':
            if has_dna and not tetrapod and not old:
                return 'living', 'has DNA records'
            return 'extinct', 'Catalogue of Life'
        if name in self.gone and col != 'living' and flag != 'extant' and not has_dna:
            return 'extinct', 'Catalogue of Life'
        if flag == 'extinct':
            if has_dna and not (tetrapod and col != 'living'):
                return 'living', 'has DNA records'          # PBDB marks many living crabs, corals and plankton as extinct
            if col == 'living' and not old:
                return 'living', 'Catalogue of Life'
            return 'extinct', 'Paleobiology Database'
        if flag == 'blank' and not has_dna and col != 'living':
            if old:
                return 'extinct', 'last fossil is over 5 million years old'
            if tetrapod and col is None:
                return 'extinct', 'fossil land vertebrate unknown to every list of living species'
        if flag is None and col is None and not has_dna:       # perhaps an old name for a species that is known to be extinct
            now = self.current(name) or (name,)
            if all((self.col.get(x) or self.listed.get(x)) == 'extinct' for x in now):
                return 'extinct', 'Catalogue of Life'
            if name in now and self.pbdb_older.get(name, ('',))[0] == 'extinct':
                return 'extinct', 'Paleobiology Database'
            if name in now and name in self.fossil:
                return 'extinct', 'Wikidata'
        if ott_extinct and not has_dna and col is None and flag is None:
            return 'extinct', 'Open Tree taxonomy'
        return 'living', ''


def right_marks(taxa):
    """The list of the fossil database without a mistake: it marks some extinct species as living, see curated/marked_living.csv. The marks of their genera and
    larger groups stay as they are: most of those have living members as well."""
    wrong = {int(r['number']): r['name'] for r in curated('marked_living.csv')}
    for number, name in zip(taxa.taxon_no, taxa.accepted_name):
        if number in wrong and wrong[number] != name:
            raise SystemExit(f'marked_living.csv: {number} is not {wrong[number]}, but {name}')
    return taxa.assign(is_extant=taxa.is_extant.mask(taxa.accepted_no.isin(list(wrong)), 'extinct'))


def pbdb_species(taxa):
    """Two tables: species name -> (flag, youngest possible age, land vertebrate, author), and the same for names now merged into it."""
    s = right_marks(taxa[taxa.accepted_rank == 'species'])
    s = s.assign(taxon_name=s.taxon_name.map(plain), accepted_name=s.accepted_name.map(plain))
    s = s[s.taxon_name.str.count(' ') == 1]
    tetrapods = {'Mammalia', 'Aves', 'Reptilia', 'Amphibia', 'Saurischia', 'Ornithischia'}
    good, merged = {}, {}
    order = s.difference.isna().map({True: 0, False: 1})
    s = s.assign(order=order).sort_values('order', kind='stable')
    for name, now, why, flag, last, cls, who in zip(s.taxon_name, s.accepted_name, s.difference, s.is_extant, s.lastapp_min_ma, s['class'], s.taxon_attr):
        v = (flag if isinstance(flag, str) else 'blank', last if last == last else None, cls in tetrapods, who if isinstance(who, str) else '')
        if not isinstance(why, str) or why in GOOD_NAME:
            good.setdefault(name, v)
            good.setdefault(now, v)
        else:
            merged.setdefault(name, v)
    return good, {n: v for n, v in merged.items() if n not in good}
