"""Step 8. Common names, other scientific names, and how well known each organism is.

Species and genera: a name set by hand, else the title of the English Wikipedia page, else the name that most of these
sources agree on: NCBI, GRIN Taxonomy (plants), Catalogue of Life, Wikidata. Larger groups: set by hand, else NCBI, else
Wikipedia's title in the plural. Wikidata's common names are not used above the genus: some are plainly wrong there
(Archaea was "African bullfrog"). A name that five or more species carry ("rim lichen") says what kind of thing they are,
not which one, so it is not used as the name of a species.
"How well known" is the number of Wikipedia languages with a page. It only sorts search results and labels.
"""
import collections
import csv
import html
import io
import re
import zipfile

from common import CATALOGUE, LEVEL, SMALL, catalogue_number, curated, load, log, ott, raw, read_taxonomy, save
from status import bare, plain, spelling

MOST = 8            # common names kept for one organism


def rows(*path):
    with open(raw(*path), encoding='utf8', newline='') as f:
        yield from csv.DictReader(f)


def key(name):
    return re.sub(r'[^a-z0-9]+', ' ', name.lower()).strip()


def tidy(name):
    """A name without notes in brackets and stray marks; '' if it is not usable as a name."""
    name = re.sub(r'\s*\([^)]*\)', '', html.unescape(name)).replace('’', "'").replace('_', ' ').replace(' & ', ' and ')
    name = re.sub(r'\s+', ' ', name).strip(' .,;:*"').replace(' famly', ' family').replace('wingedflower', 'winged flower')      # typing mistakes in NCBI's list
    if not 2 < len(name) <= 60 or re.search(r'[\d?/|<>=:\[\]{}@#]|\bsp\b|\bspp\b|;', name) or not re.search('[A-Za-z]{2}', name):
        return ''
    return name


class Casing:
    """Turns "African Bullfrog" into "African bullfrog". Which words keep their capital is learned from Wikipedia's titles
    (a capital on the first word and on names of people and places) and from NCBI and GRIN (a capital on those names only)."""

    def __init__(self, titles, others):
        self.up, self.low = collections.Counter(), collections.Counter()
        for words in [re.findall(r"[A-Za-z']+", t)[1:] for t in titles] + [re.findall(r"[A-Za-z']+", t) for t in others]:
            for w in words:
                (self.up if w[0].isupper() else self.low)[w.lower()] += 1

    def __call__(self, name):
        def one(m):
            w = m[0]
            if w[1:].lower() != w[1:]:
                return w if not w.isupper() or len(w) < 4 else w.lower()
            k = w.lower()
            base = k[:-2] if k.endswith("'s") else k
            if self.low[k] > self.up[k] or (not self.up[k] and self.low[base] > self.up[base]):
                return k
            if not self.up[k] and not self.up[base] and k == base and m.end() == len(name):
                return k                        # a last word that no list knows is the kind of organism: "Crimson-breasted gonolek"
            return w
        name = re.sub(r"[A-Za-z][A-Za-z']*", one, name)
        return name[0].upper() + name[1:]


ONE_AND_MANY = re.compile(r'(deer|fish|sheep|bison|grouse|moose|swine|cattle|bamboo|algae|bacteria|fungi|mice|lice|geese|people|squid|plankton|elk|teal|snipe|moss|kelp|yeast|mold|mould|smut|rust|mildew|grass|coral|sundew|heather|lichens?|family|allies|relatives|others|life|sandgrouse|knotweed|duckweed|seaweed|broomrape|mistletoe|shrimp|krill|trout|salmon|tuna|cod|eelpout|carp|perch|pike|bass|mackerel|herring)$', re.I)


# A Wikipedia title such as "Trichiaceae" is a scientific name, also where our lists do not have it.
SCIENTIFIC = re.compile(r'[A-Z][a-z]+(oidea|ida|idae|inae|ineae|aceae|phyceae|archaea|orea|oidei|ales|iformes)$')


def plural(name):
    """"Squirrel" -> "Squirrels", for groups named after Wikipedia's title."""
    last = name.split(' ')[-1]
    if ',' in name or ONE_AND_MANY.search(name) or last.endswith('s') and not last.endswith(('ss', 'us', 'is')):
        return name
    if name.lower().startswith('bird-of-paradise'):
        return 'Birds-of-paradise'
    for end, many in (('mouse', 'mice'), ('louse', 'lice'), ('goose', 'geese'), ('man', 'men'), ('fungus', 'fungi'), ('alga', 'algae'),
                      ('bacterium', 'bacteria'), ('calf', 'calves'), ('wolf', 'wolves'), ('leaf', 'leaves'), ('fly', 'flies')):
        if last.lower().endswith(end) and last.lower() not in ('caiman', 'human', 'mongoose', 'talisman'):
            return name[:-len(end)] + many
    if re.search(r'[^aeiou]y$', name):
        return name[:-1] + 'ies'
    return name + ('es' if re.search(r'(s|x|z|ch|sh)$', name) else 's')


def catalogue_names(wanted, here):
    """English common names in the Catalogue of Life: id -> names for what has its id from there, and scientific name -> names for everything else."""
    named = collections.defaultdict(list)
    with zipfile.ZipFile(raw('col.zip')) as z:
        with io.TextIOWrapper(z.open('VernacularName.tsv'), encoding='utf8', newline='\n') as f:
            next(f)
            for line in f:
                c = line.rstrip('\n').split('\t')
                if c[4] == 'eng':
                    named[c[0]].append(c[2])
        out = collections.defaultdict(list)
        with io.TextIOWrapper(z.open('NameUsage.tsv'), encoding='utf8', newline='\n') as f:
            head = [h.split(':')[-1] for h in f.readline().rstrip('\n').split('\t')]
            i, n, r = head.index('ID'), head.index('scientificName'), head.index('rank')
            for line in f:
                c = line.split('\t', max(i, n, r) + 1)
                if c[i] not in named or c[r] not in SMALL:
                    continue
                if catalogue_number(c[i]) in here:
                    out[catalogue_number(c[i])] = named[c[i]]
                elif plain(c[n]) in wanted:
                    out[plain(c[n])] += named[c[i]]
    return out


def grin_names():
    """English common names of plants in GRIN Taxonomy: scientific name -> names, under older names too."""
    use, up = {}, {}
    with open(raw('grin', 'NameUsage.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.rstrip('\n').split('\t')
            use[c[0]] = c[4].replace(' x ', ' × ')
            if c[6] == 'synonym':
                up[c[0]] = c[1]
    named = collections.defaultdict(list)
    with open(raw('grin', 'VernacularName.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.rstrip('\n').split('\t')
            if c[2] == 'eng' and c[0] in use:
                named[c[0]].append(c[1])
    out = {use[k]: v for k, v in named.items() if k not in up}
    for k, a in up.items():
        if a in named and ' ' in use[k]:
            out.setdefault(use[k], named[a])
    return out


class Meant:
    """Tells which organism of the tree an entry of Wikidata is about. The Open Tree number that it has there can be the one of another organism: the
    number of the plains zebra is the one of the quagga, which is only a part of it. So the scientific names are compared as well. But a name alone is not
    enough either: Cooksonia is an early land plant and a butterfly."""

    def __init__(self, tax, here, same, also, accepted, called, titles={}, lower={}, told={}):
        """here: ids on the tree. same: id that is gone -> the one that stands for it. also: name on the tree -> its other names.
        accepted: names of species that the Catalogue of Life accepts. called: entry -> its scientific names. titles: entry -> title of its article.
        lower: see status.catalogue_of_life(). told: entry -> id of what the tree has for its number in the Catalogue of Life, 0 if the tree does not have it."""
        self.tax, self.here, self.same, self.also, self.accepted, self.told = tax, here, same, also, accepted, told
        # "Equus ferus caballus" is the horse, Equus caballus. And if the title is the name of a species here, then the article is about this one.
        self.called = {i: names | {lower[bare(n)] for n in names if bare(n) in lower} for i, names in called.items()}
        species = {plain(tax[o][0]) for o in here}
        self.called.update((i, {title}) for i, title in ((i, title.partition(' (')[0]) for i, title in titles.items()) if ' ' in title and title in species)
        wanted = {self.key(n) for names in self.called.values() for n in names}
        self.named, self.once = collections.defaultdict(set), collections.defaultdict(set)         # once: what it was called once, or is called elsewhere
        for o in here:
            for n in self.names(o):
                if self.key(n) in wanted:
                    (self.named if n == plain(tax[o][0]) else self.once)[self.key(n)].add(o)
        self.many = collections.Counter(x[0] for x in tax.values() if x[0] in wanted)

    def names(self, o):
        """The names of an organism on the tree, without the sign of a cross."""
        return {plain(n) for n in (self.tax[o][0], *self.also.get(self.tax[o][0], ()))}

    @staticmethod
    def key(name):
        return spelling(name) if ' ' in name else name

    def inside(self, o, group):
        while o in self.tax and o != group:
            o = self.tax[o][4]
        return o == group

    def fits(self, o, x):
        """Can x, which has the name of an entry, be what the entry is about? o: the number that the entry has in Open Tree. What has it is not on the tree, or
        it is something else. Species of two words hardly ever share their name. Genera and larger groups do, unless they are in one class."""
        if ' ' in self.tax[x][0]:
            return True
        if o not in self.tax:
            return self.many[self.tax[x][0]] < 2
        around = set()
        while o and o not in around:
            around.add(o)
            o = self.tax[o][4]
        while x not in around and self.tax[x][4]:
            x = self.tax[x][4]
        while x in around and self.tax[x][1] not in LEVEL and self.tax[x][4]:
            x = self.tax[x][4]
        return x in around and LEVEL.get(self.tax[x][1], 99) <= LEVEL['class']

    def __call__(self, o, entry):
        """(id of the organism or 0, is the name the same as well?) for an entry and the number that it has there."""
        o, names = self.same.get(o, o), self.called.get(entry, set())
        mine = self.names(o) if o in self.here else set()
        if mine and not names or names & mine:
            return o, bool(names)
        if self.told.get(entry):
            return self.told[entry], True
        fit = lambda some: {x for x in some if entry not in self.told and self.fits(o, x)}
        found = fit(x for n in names for x in self.named.get(self.key(n), ()))
        if len(found) > 1:
            found = {x for x in found if plain(self.tax[x][0]) in names}
        if len(found) == 1 and not (mine and ' ' not in self.tax[o][0] and self.inside(*found, o)):        # an entry about a genus can have the name of its best-known species
            return *found, True
        if any(n.startswith(m + ' ') for m in mine for n in names if ' ' in m):        # the chicken, which is not here by itself, is a part of its species
            return o, True
        last = lambda names: {self.key(n).split(' ')[-1] for n in names}
        found = fit(x for n in names for x in self.once.get(self.key(n), ()))
        if len(found) == 1 and (self.inside(o, *found) or not last(names) & last(mine)):
            return *found, True
        if not mine or names & self.accepted and mine & self.accepted:         # two different species
            return 0, False
        return o, False


def main():
    living, fossils, split = load('living'), load('fossils'), load('split_groups')
    tax = read_taxonomy(living['same'])
    tax.update(load('taxonomy'))
    here = {int(l[3:]) for l in living['label'] if l.startswith('ott')} | set(split)
    now = lambda o: living['same'].get(o, o)                # other lists may know a species by the number of an older name
    plants = {}

    def is_plant(o):
        if o not in plants:
            plants[o] = tax[o][0] == 'Archaeplastida' or bool(tax[o][4]) and is_plant(tax[o][4])
        return plants[o]
    by_name = collections.defaultdict(list)
    for o in here:
        by_name[tax[o][0]].append(o)
    by_older = {x: by_name[name] for name, older in living['also'].items() if name in by_name for x in older if x not in by_name}
    scientific = {t[0] for t in tax.values()} | {x[0] for w in ('species', 'genera', 'groups') for x in fossils[w].values()}
    scientific |= {n for a in fossils['alt'].values() for n in a} | {n for a in living['also'].values() for n in a}
    first = {n.partition(' ')[0] for n in scientific if ' ' in n}
    second = {n.split(' ')[1] for n in scientific if n.count(' ') == 1 and n.split(' ')[1].islower()}

    def is_scientific(name, backed=False):
        """backed: another list gives it as an English name. "Red panda" could pass for a scientific name otherwise."""
        name = name.replace('"', '').replace(' × ', ' ')
        w = name.split(' ')
        if len(w) > 1 and name in scientific:
            return True
        return not backed and (name in scientific or w[0] in first and len(w) > 1 and all(x in second for x in w[1:]))
    log('names of living things', len(here))

    title, links = {}, collections.Counter()                 # Wikipedia page and number of languages
    number, numbers, told = lambda text: int(text) if text.isdigit() else 0, load('catalogue_numbers'), {}
    for r in rows('wikidata', 'enwiki_col.csv'):
        if r['col'] in numbers:
            told[r['i']] = told.get(r['i']) or numbers[r['col']]
    pages = [*((number(r['ott']), r) for r in rows('wikidata', 'enwiki_ott.csv')), *((numbers.get(r['col'], 0), r) for r in rows('wikidata', 'enwiki_col.csv'))]
    crosses = {plain(tax[o][0]): o for o in map(ott, (living['label'][v] for v in living['crosses']))}          # few lists have a number for a cross
    pages += [(crosses[plain(r['name'])], r) for r in rows('wikidata', 'crosses.csv') if plain(r['name']) in crosses]
    english, called = list(rows('wikidata', 'english.csv')), collections.defaultdict(set)
    entries = {r['i'] for _, r in pages} | {r['i'] for r in english}
    with open(raw('items', 'name.csv'), encoding='utf8', newline='') as f:
        for i, name in csv.reader(f):
            if i in entries:
                called[i].add(plain(name))
    lists = load('catalogue_of_life')
    meant, best = Meant(tax, here, living['same'], living['also'], lists['col'].keys(), called, {r['i']: r['title'] for _, r in pages}, lists['lower'], told), {}
    for o, r in pages:
        o, sure = meant(o, r['i'])
        if o:
            best[o] = max(best.get(o, (False, -1, '')), (sure, int(r['links'] or 0), r['title']))
    for o, (_, n, name) in best.items():
        title['ott', o], links['ott', o] = name, n
    kept = {**{i: x[0] for i, x in fossils['groups'].items()}, **{i: x[0] for i, x in fossils['species'].items()}}
    named = collections.defaultdict(list)
    for i, n in kept.items():
        named[n].append(i)
    alike = collections.defaultdict(list)
    for i, x in fossils['species'].items():
        alike[spelling(plain(x[0]))].append(i)
    for r in rows('wikidata', 'pbdb.csv'):
        i, n = int(r['pbdb']), int(r['links'] or 0)
        if i in kept and n >= links['pbdb', i]:
            links['pbdb', i] = n
            title['pbdb', i] = r['title']
    alias = collections.defaultdict(list)
    for r in rows('wikidata', 'fossilwiki.csv'):
        t = named.get(r['name'])
        if not t and ' ' in r['name']:                       # Mosasaurus hoffmanni and Mosasaurus hoffmannii
            t = alike.get(spelling(r['name']))
            if t and len(t) == 1:
                alias['pbdb', t[0]].append(r['name'])
        if t and len(t) == 1 and ('pbdb', t[0]) not in title:
            links['pbdb', t[0]] = int(r['links'] or 0)
            title['pbdb', t[0]] = r['title']
    log('with an English Wikipedia page: living', sum(1 for w, _ in title if w == 'ott'), 'extinct', sum(1 for w, _ in title if w == 'pbdb'))

    found = collections.defaultdict(dict)                    # source -> thing -> names
    ncbi = {}
    with open(raw('ott', 'taxonomy.tsv'), encoding='utf8') as f:
        next(f)
        for line in f:
            c = line.split('\t|\t')
            if 'ncbi:' in c[4] and now(int(c[0])) in here:
                ncbi.setdefault(re.search(r'ncbi:(\d+)', c[4])[1], ('ott', now(int(c[0]))))
    with open(raw('ncbi', 'names.dmp'), encoding='utf8') as f:
        for line in f:
            c = line.rstrip('\t|\n').split('\t|\t')
            if c[0] in ncbi and c[3] in ('genbank common name', 'common name'):
                where = 'ncbi' if c[3][0] == 'g' else 'ncbi other'
                found[where].setdefault(ncbi[c[0]], []).append(c[1])
    small = {n for some in (by_name, by_older) for n, o in some.items() if tax[o[0]][1] in SMALL}
    for where, table in (('grin', grin_names()), ('catalogue of life', catalogue_names(small, here))):
        for n, names in table.items():
            for o in [n] if isinstance(n, int) else by_name.get(n) or by_older.get(n, ()):
                # A new animal can share its name with a plant. Names of the Catalogue go to such a one by its id alone.
                if tax[o][1] in SMALL and (is_plant(o) if where == 'grin' else o == n or o < CATALOGUE):
                    found[where]['ott', o] = names if n in by_name else [*found[where].get(('ott', o), ()), *names]
    for r in english:
        o, _ = meant(number(r['ott']), r['i'])
        if o and tax[o][1] in SMALL:
            found['wikidata'].setdefault(('ott', o), []).append(r['n'])
    hand = {}
    for r in curated('common_names.csv'):
        t = (r['source'], int(r['id']))
        name = tax[t[1]][0] if t[0] == 'ott' else kept[t[1]]
        assert name == r['scientific'], r
        hand[t] = r
    log({w: len(x) for w, x in found.items()})

    def own_names(t):
        name = tax[t[1]][0] if t[0] == 'ott' else kept[t[1]]
        return {name, *name.split(' ')[:1], *living['also'].get(name, ())}

    backed = collections.defaultdict(set)                    # thing -> its names in the lists other than Wikipedia
    for table in found.values():
        for t, names in table.items():
            backed[t] |= {key(tidy(n)) for n in names}
    titles = {t: tidy(name) for t, name in title.items()}
    titles = {t: n for t, n in titles.items() if n}
    plainly = {t for t, n in titles.items() if not is_scientific(n, key(n) in backed[t])}
    everyday = collections.Counter(w for t in plainly for w in re.findall(r"[a-z']+", ' '.join(titles[t].split(' ')[1:])))
    users = collections.defaultdict(list)
    for t, n in titles.items():
        # "Tapir" and "Florida panther" could pass for scientific names too, but "tapir" and "panther" are everyday words.
        if t in plainly or everyday[n.split(' ')[-1].lower()] >= 2 and n not in own_names(t):
            found['wikipedia'][t] = [n]
            users[n].append(t)
    for n, things in users.items():                          # one page for several species: the name goes to those that others give it to
        sure = [t for t in things if key(n) in backed[t]]
        if len(things) > 1 and sure:
            for t in set(things) - set(sure):
                if t[0] == sure[0][0]:
                    del found['wikipedia'][t]
    casing = Casing([x[0] for x in found['wikipedia'].values()],
                    [n for w in ('ncbi', 'ncbi other', 'grin') for x in found[w].values() for n in x if re.search(r'(^| )[a-z]', n)])

    common, origin = {}, {}
    order = ['wikipedia', 'ncbi', 'grin', 'catalogue of life', 'wikidata', 'ncbi other']
    for t in {t for x in found.values() for t in x} | set(hand):
        own = tax[t[1]] if t[0] == 'ott' else fossils['groups'].get(t[1]) or (kept[t[1]], 'species')
        is_small = own[1] in SMALL
        seen, pool = {key(own[0])} | {key(n) for n in living['also'].get(own[0], ())}, []
        if t in hand:
            seen |= {key(x) for x in hand[t]['wrong'].split('; ')}
        for i, w in enumerate(order):
            for k, n in enumerate(found[w].get(t, ())):
                n = tidy(n)
                if n and key(n) not in seen and (is_small or key(plural(n)) not in seen) and (not SCIENTIFIC.match(n) or is_small and w != 'wikipedia') and (w == 'wikipedia' or not is_scientific(n, True)):
                    seen.add(key(n))
                    same = [tidy(x) for o in order for x in found[o].get(t, ()) if key(tidy(x)) == key(n)]
                    votes = sum(any(key(tidy(x)) == key(n) for x in found[o].get(t, ())) for o in order)
                    if w != 'wikipedia':            # "broad-bean" and "broad bean": the way most lists write it
                        n = min(same, key=lambda x: (-sum(y.lower() == x.lower() for y in same), x.count('-')))
                    n = casing(n)
                    if w == 'wikipedia' and not is_small:
                        n = plural(n)
                    n = n[0].upper() + n[1:]
                    first_choice = w == ('wikipedia' if is_small else 'ncbi')
                    pool.append((not first_choice, -votes if is_small else 0, i, k, n, w))
        pool.sort()
        names, where = [x[4] for x in pool], pool[0][5] if pool else ''
        if not is_small and len(names) > 1:         # "Tonguefishes" is enough, no need for "Tonguefish" too
            names = names[:1] + [n for n in names[1:] if key(plural(n)) != key(names[0])]
        if t in hand and hand[t]['common']:
            name = hand[t]['common']
            names, where = [name] + [n for n in names if key(n) != key(name)], 'hand'
        names = [n for i, n in enumerate(names) if key(n) not in {key(x) for x in names[:i]}]
        if names:
            common[t], origin[t] = names[:MOST], where
    shared = collections.defaultdict(list)
    for t, names in common.items():
        if t[0] == 'ott' and origin[t] in ('catalogue of life', 'wikidata', 'ncbi other', 'grin') and tax[t[1]][1] in SMALL:
            shared[key(names[0])].append(t)
    for n, things in shared.items():
        if len(things) >= 5:
            for t in things:
                common[t] = common[t][1:]
                if not common[t] or len(shared.get(key(common[t][0]), ())) >= 5:
                    del common[t], origin[t]
    log('with a common name', len(common), dict(collections.Counter(origin.values())))
    for i, a in fossils['alt'].items():
        alias['pbdb', i] += a
    save('names', dict(common=common, origin=origin, links=dict(links), title=title, alias=dict(alias)))


if __name__ == '__main__':
    main()
