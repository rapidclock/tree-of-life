"""Step 8. Common names, other scientific names, and how well known each organism is.

Species and genera: a name set by hand, else the title of the English Wikipedia page, else the name that most of these
sources agree on: NCBI, GRIN Taxonomy (plants), Catalogue of Life, Wikidata. Larger groups: set by hand, else NCBI, else
Wikipedia's title in the plural. Wikidata's common names are not used above the genus: some are plainly wrong there
(Archaea was "African bullfrog"). A name that five or more species carry ("rim lichen") says what kind of thing they are,
not which one, so it is not used as the name of a species. The same goes for the name of the genus alone. And some titles of
Wikipedia are scientific names that our lists do not have: see is_latin.
"How well known" is the number of Wikipedia languages with a page. It only sorts search results and labels.
"""
import collections
import csv
import difflib
import functools
import html
import io
import re
import zipfile

from common import CATALOGUE, LEVEL, SMALL, catalogue_number, curated, load, log, ott, raw, read_taxonomy, save
from doubles import stem
from match import Groups
from status import bare, plain, spelling

LOW = SMALL - {'genus', 'subgenus', 'section', 'species group'}          # species, and what is smaller
MOST = 8            # common names kept for one organism


def rows(*path):
    with open(raw(*path), encoding='utf8', newline='') as f:
        yield from csv.DictReader(f)


def key(name):
    return re.sub(r'[^a-z0-9]+', ' ', name.lower()).strip()


def bare_letters(name):
    return re.sub(r'[^a-z]', '', name.lower())


def tidy(name):
    """A name without notes in brackets and stray marks; '' if it is not usable as a name, such as "s__Lactococcus_A piscium", a code for a bacterium."""
    if re.match('[a-z]__', name):
        return ''
    name = re.sub(r'\s*\([^)]*\)', '', html.unescape(name)).replace('_', ' ').replace(' & ', ' and ')
    name = re.sub("[`´](?=s\\b)|’", "'", name).replace('`', 'ʻ')          # "Blakiston`s", and the ʻokina, a letter of Hawaiian: "`ohai"
    name = re.sub(r'[()“”„"]', '', name)                                # a bracket or quotation mark without its partner
    name = re.sub(r'\s+', ' ', name).strip(' .,;:*').replace(' famly', ' family').replace('wingedflower', 'winged flower')      # typing mistakes in NCBI's list
    name = re.sub(r'(?i) genus$', '', name)                             # "buttercup genus"
    if not 2 < len(name) <= 60 or re.search(r'[\d?/|<>=:\[\]{}@#]|\bsp\b|\bspp\b|;', name) or not re.search('[A-Za-z]{2}', name):
        return ''
    return respelled().get(key(name), name)


@functools.cache
def respelled():
    """Spelling mistakes in the lists, such as "Coomon stinkhorn": the key of the wrong name -> the right one."""
    return {key(r['wrong']): r['right'] for r in curated('misspelled_names.csv')}


# The syllables of Chinese in Latin letters: for each first sound the rest.
PINYIN = {first + rest for some, rests in (
    ('b', 'a ai an ang ao ei en eng i ian iao ie in ing o u'), ('p m', 'a ai an ang ao ei en eng i ian iao ie in ing o ou u'), ('m', 'e iu'), ('f', 'a an ang ei en eng o ou u'),
    ('d t n l', 'a ai an ang ao e eng i ian iao ie ing ong ou u uan uo'), ('d t l', 'un'), ('d t', 'ui'), ('d n l', 'ei iu'), ('d n', 'en'), ('n l', 'iang in ue'), ('d l', 'ia'),
    ('g k h', 'a ai an ang ao e ei en eng ong ou u ua uai uan uang ui un uo'), ('j q x', 'i ia ian iang iao ie in ing iong iu u uan ue un'),
    ('zh ch sh', 'a ai an ang ao e ei en eng i ou u ua uai uan uang ui un uo'), ('zh ch', 'ong'), ('r', 'an ang ao e en eng i ong ou u uan ui un uo'),
    ('z c s', 'a ai an ang ao e en eng i ong ou u uan ui un uo'), ('y', 'a an ang ao e i in ing ong ou u uan ue un'), ('w', 'a ai an ang ei en eng o u'), (' ', 'a ai an ang ao e en er ou'))
    for first in (some.split(' ') if some != ' ' else ['']) for rest in rests.split(' ')}


def is_chinese(name):
    """GRIN has Chinese names in our letters among the English ones: "duo hua su xin" for Jasminum polyanthum."""
    words = name.lower().split(' ')
    return len(words) > 1 and PINYIN.issuperset(words)


def without_lists(names):
    """Without names that are several in one: "Common hamster, european hamster, black-bellied hamster"."""
    return [n for n in names if ',' not in n] or [n.split(',')[0] for n in names[:1]]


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


WORD = re.compile(r'[^\W\d_]+')
TWO_WORDS = re.compile(r'[A-Z][a-zë-]+ [a-zë-]+')
LATIN = re.compile(r'(a|us|um|is|ae|i|e|es|ens|ans|os|on|ys|ex|ix|ax|er|or|yx|ops|al|il|en)$')


def is_latin(title, name, rank, entry, known, english):
    """Is the title of an article a scientific name that the tree does not have? Wikipedia can use a newer or older one
    ("Saxatilia frenata" for Crenicichla frenata), or spell it in another way ("Panthera gombaszogensis").
    name, rank: of the organism here, entry: scientific names in the article's entry of Wikidata, known: titles that are
    scientific names in the Catalogue of Life, older ones too, english: how often the lists of English names use a word."""
    if '×' in title:
        return True
    strange = all(english[w] < 2 for w in WORD.findall(title.lower()))
    if ' ' in title:
        return title in known or any(spelling(title) == spelling(n) for n in entry) or strange and bool(TWO_WORDS.fullmatch(title) and LATIN.search(title))
    return strange and (title in known or any(title == n.split(' ')[0] for n in entry) or
                        rank == 'genus' and not name.startswith(title) and difflib.SequenceMatcher(None, title, name).ratio() >= .8)


def is_other_name(title, name):
    """Two names of a species, and not one in two spellings."""
    if not TWO_WORDS.fullmatch(title) or ' ' not in name:
        return False
    like = lambda a, b: difflib.SequenceMatcher(None, a, b).ratio()
    return like(title.split(' ')[0], name.split(' ')[0]) < .85 or like(title.split(' ')[1], name.split(' ')[-1]) < .8


def is_form(name, scientific):
    """ "Mentha longifolia var. asiatica", "Cryptococcus neoformans serotype A" and "Marmoratus species group" are no everyday names."""
    w = name.split(' ')
    return len(w) > 2 and ' '.join(w[:2]) in scientific or w[-1].lower() in ('complex', 'group')


def is_genus_alone(name, own, where, lists, species, older=()):
    """Plant and fish lists often give a species the name of its genus: "Psychotria" for one of 2,000. That is right for the
    only species of a genus, where Wikipedia or NCBI's first choice say so ("Boa" for Boa constrictor), and where two lists
    agree ("Vanilla" for Vanilla planifolia). species: how many each genus has, lists: how many give this name. older: older names of the
    species. Ouret lanata was Aerva lanata once, and "Aerva" is no name for it now."""
    genus, _, rest = own.partition(' ')
    if not rest or where in ('wikipedia', 'ncbi') or lists >= 2:
        return False
    return key(name) == key(genus) and species[genus] > 1 or key(name) in {key(x.split(' ')[0]) for x in older} - {key(genus)}


def owners(also, here):
    """Older name -> name of the organism that it belongs to. Two organisms can have it, because lists do not agree: "Zonitoides nitidus" is an older name of
    Zonitoides nitida and of Helix nitens. Then it is the one with the same genus and word, or else with the same or the most similar word, whatever their endings."""
    def alike(a, b):
        one, other = a.split(' ')[-1], b.split(' ')[-1]
        return spelling(a) == spelling(b), stem(one) == stem(other), difflib.SequenceMatcher(None, one, other).ratio()
    carry = collections.defaultdict(list)
    for name, older in also.items():
        for x in older if name in here else ():
            if x not in here:
                carry[x].append(name)
    return {x: names[0] if len(names) == 1 else max(names, key=lambda n: alike(n, x)) for x, names in carry.items()}


# Names of animals, of plants with fungi and algae, and of bacteria are given under three sets of rules. So an animal and a fungus can have the same name.
CODES = {'Metazoa': 'zoological', 'Archaeplastida': 'botanical', 'Fungi': 'botanical', 'Bacteria': 'bacterial', 'Archaea': 'bacterial'}


def bearers(things, code, code_of):
    """Which of these organisms with one scientific name does a list mean, if it says under which rules the name was given? Stenella is a genus of dolphins and one
    of fungi. For other organisms, such as ciliates and some algae, the tree does not tell the rules. They only count if no other one fits."""
    return [o for o in things if code and code_of(o) == code] or [o for o in things if not code or not code_of(o)]


def catalogue_names(wanted, here, titles):
    """English common names in the Catalogue of Life: id -> names for what has its id from there, and (scientific name, rules for it, see CODES) -> names
    for everything else. Which of these titles are scientific names there. And the common names that it has in other languages only."""
    named, known, english, other = collections.defaultdict(list), set(), set(), set()
    with zipfile.ZipFile(raw('col.zip')) as z:
        with io.TextIOWrapper(z.open('VernacularName.tsv'), encoding='utf8', newline='\n') as f:
            next(f)
            for line in f:
                c = line.rstrip('\n').split('\t')
                if c[4] == 'eng':
                    named[c[0]].append(c[2])
                    english.add(key(tidy(c[2])))
                elif c[4]:
                    other.add(key(tidy(c[2])))
        out = collections.defaultdict(list)
        with io.TextIOWrapper(z.open('NameUsage.tsv'), encoding='utf8', newline='\n') as f:
            head = [h.split(':')[-1] for h in f.readline().rstrip('\n').split('\t')]
            i, n, r, code = (head.index(x) for x in ('ID', 'scientificName', 'rank', 'code'))
            for line in f:
                c = line.split('\t', max(i, n, r, code) + 1)
                if plain(c[n]) in titles:
                    known.add(plain(c[n]))
                if c[i] not in named or c[r] not in SMALL:
                    continue
                if catalogue_number(c[i]) in here:
                    out[catalogue_number(c[i])] = named[c[i]]
                elif plain(c[n]) in wanted:
                    out[plain(c[n]), c[code]] += named[c[i]]
    return out, known, other - english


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


KINGDOMS = {'Animalia': 'Metazoa', 'Metazoa': 'Metazoa', 'Plantae': 'Archaeplastida', 'Viridiplantae': 'Archaeplastida', 'Archaeplastida': 'Archaeplastida',
            'Fungi': 'Fungi', 'Bacteria': 'Bacteria', 'Archaea': 'Archaea'}


class Around:
    """The groups that Wikidata puts around its entries, compared with the place of organisms on the tree. Genera and families of different groups share names:
    Cynodon is a grass and a fish, and Mitra is a snail and a one-celled animal."""

    def __init__(self, tax, around, called={}):
        """around: entry -> names of the groups around it, from small to large. called: entry -> its own scientific names."""
        self.tax, self.around, self.called, self.groups, self.lines = tax, around, called, collections.defaultdict(set), {}
        self.there = {n for names in set(around.values()) for n in names}
        self.many = collections.Counter(x[0] for x in tax.values())
        for o, x in tax.items():
            if x[0] in self.there and LEVEL['tribe'] <= LEVEL.get(x[1], 0) <= LEVEL['class']:
                self.groups[x[0]].add(o)

    def line(self, x):
        """An organism and the groups around it, from small to large: their ids."""
        if x not in self.lines:
            out, o = [], x
            while o in self.tax and o not in out:
                out.append(o)
                o = self.tax[o][4]
            self.lines[x] = out
        return self.lines[x]

    def level(self, entry, x):
        """The level of the smallest group around an entry that holds x as well: 99 if there is none up to a class."""
        level, names = 0, self.around.get(entry, ())
        for o in self.line(x)[1:]:
            own = LEVEL.get(self.tax[o][1])
            level = max(level, own or 0)
            if level > LEVEL['class']:
                break
            if self.tax[o][0] in names:
                return level if own else level + .5         # larger than what it holds
        return 99

    def kingdom(self, entry):
        """'' if it is in none of them, None if Wikidata does not say so."""
        names = *self.called.get(entry, ()), *self.around.get(entry, ())
        return next((KINGDOMS[n] for n in names if n in KINGDOMS), '' if {'Biota', 'Eukaryota', 'Chromista', 'Protista', 'Protozoa'} & {*names} else None)

    def unit(self, line):
        """The part of the tree around an organism in which hardly any two genera have one name: its phylum, but the order for insects, because they are so
        many, and the subphylum for the other arthropods."""
        names = {self.tax[o][0] for o in line}
        ranks = ('superorder', 'order') if 'Insecta' in names else ('subphylum', 'phylum') if 'Arthropoda' in names else ('phylum',)
        return next((o for rank in ranks for o in line if self.tax[o][1] == rank), None)

    def another(self, entry, x):
        """Is an organism on the tree another one than the entry is about, although the names are the same?"""
        line, around = self.line(x), self.around.get(entry, ())
        names = {self.tax[o][0] for o in line}
        if not around or LEVEL.get(self.tax[x][1], 0) >= LEVEL['class'] or self.level(entry, x) <= LEVEL['order' if 'Insecta' in names else 'class']:
            return False
        mine, theirs = self.kingdom(entry), next((n for n in ('Metazoa', 'Archaeplastida', 'Fungi', 'Bacteria', 'Archaea') if n in names), '')
        if mine != theirs and mine is not None and {mine, theirs} & {'Metazoa', 'Bacteria', 'Archaea'}:
            return True
        # Two genera of plants, algae and fungi can't have one name. So if lists put it into different groups, they just do not agree, unless there are two after all.
        if theirs != 'Metazoa' and mine == theirs and self.many[self.tax[x][0]] < 2:
            return False
        # Are the groups that Wikidata puts around it, and that the tree has too, all somewhere else?
        unit, others = self.unit(line), {o for n in around for o in self.groups.get(n, ())} - {*line}
        return bool(unit and others) and self.tax[unit][0] not in around and not any(unit in self.line(o) for o in others)

    def another_fossil(self, entry, x):
        """The same question for a fossil: Brachyodus is a relative of the hippos and a moss. The fossil database does not know much about some of them, and
        lists have never agreed about the first animals. So only a kingdom, a phylum and an order of insects count."""
        line, around = self.line(x), self.around.get(entry, ())
        names = {self.tax[o][0] for o in line}
        if not around or 'Life' not in names or self.level(entry, x) <= LEVEL['order' if 'Insecta' in names else 'class']:
            return False
        mine, theirs = self.kingdom(entry), 'Metazoa' if 'Metazoa' in names else ''
        if mine is not None and mine != theirs and 'Metazoa' in (mine, theirs):
            return True
        unit = next((o for o in line if self.tax[o][1] == ('order' if 'Insecta' in names else 'phylum')), None)
        others = {o for n in around for o in self.groups.get(n, ())} - {*line}
        return bool(unit and others) and self.tax[unit][0] not in around and not any(unit in self.line(o) for o in others)


class Meant:
    """Tells which organism of the tree an entry of Wikidata is about. The numbers that it has there, in Open Tree and in the Catalogue of Life, can be those of
    another organism: the number of the plains zebra is the one of the quagga, which is only a part of it. So the scientific names are compared as well. But a
    name alone is not enough either: Cooksonia is an early land plant and a butterfly. So the groups around them have to fit, see Around."""

    def __init__(self, tax, here, same, also, accepted, called, titles={}, lower={}, told={}, around={}):
        """here: ids on the tree. same: id that is gone -> the one that stands for it. also: name on the tree -> its other names.
        accepted: names of species that the Catalogue of Life accepts. called: entry -> its scientific names. titles: entry -> title of its article.
        lower: see status.catalogue_of_life(). told: entry -> id of what the tree has for its number in the Catalogue of Life, 0 if the tree does not have it.
        around: see Around."""
        self.tax, self.here, self.same, self.also, self.accepted, self.told, self.around = tax, here, same, also, accepted, told, Around(tax, around, called)
        # "Equus ferus caballus" is the horse, Equus caballus. And if the title is the name of a species here, then the article is about this one.
        self.called = {i: names | {lower[bare(n)] for n in names if bare(n) in lower} for i, names in called.items()}
        species = {plain(tax[o][0]) for o in here}
        self.called.update((i, {title}) for i, title in ((i, title.partition(' (')[0]) for i, title in titles.items()) if ' ' in title and title in species)
        self.titles = titles
        wanted = {self.key(n) for names in self.called.values() for n in names}
        self.named, self.once = collections.defaultdict(set), collections.defaultdict(set)         # once: what it was called once, or is called elsewhere
        for o in here:
            for n in self.names(o):
                if self.key(n) in wanted:
                    (self.named if n == plain(tax[o][0]) else self.once)[self.key(n)].add(o)

    def names(self, o):
        """The names of an organism on the tree, without the sign of a cross and the note that a bacterium is known from its DNA alone."""
        return {plain(n).removeprefix('Candidatus ') for n in (self.tax[o][0], *self.also.get(self.tax[o][0], ()))}

    @staticmethod
    def key(name):
        return spelling(name) if ' ' in name else name

    def inside(self, o, group):
        return group in self.around.line(o)

    def near(self, entry, x):
        """An entry leads to x by its number alone, and has another name. Is it at least about something in the same part of the tree? Some numbers lead to
        another organism that was once called like this: Sphenacodon, a forerunner of the mammals, to a fish."""
        name, rank, names = self.tax[x][0], self.tax[x][1], self.called.get(entry) or {self.titles.get(entry, '')}
        last = lambda n: self.key(n).split(' ')[-1].lower()
        if last(name) in {last(n) for n in names}:
            return True
        if entry not in self.around.around:
            return bool(self.called.get(entry))         # nothing to compare, or a person
        level = self.around.level(entry, x)
        if ' ' in name or rank == 'genus':
            return level <= LEVEL['superfamily'] or level < LEVEL['class'] + 1 and max(difflib.SequenceMatcher(None, n, name).ratio() for n in names) > .85
        return level < LEVEL['class'] + 1 or name[:5] in {n[:5] for n in names}

    def fits(self, o, x, entry):
        """Can x, which has the name of an entry, be what the entry is about? o: the number that the entry has in Open Tree. What has it is not on the tree, or
        it is something else. Species of two words hardly ever share their name. Genera and larger groups do, unless they are in one class."""
        if ' ' in self.tax[x][0]:
            return True
        if self.around.another(entry, x):
            return False
        if self.around.level(entry, x) <= LEVEL['class']:
            return True
        if o not in self.tax:
            return self.around.many[self.tax[x][0]] < 2
        line = self.around.line(x)
        k = next((k for k, g in enumerate(line) if g in self.around.line(o)), len(line))           # the smallest group that holds both
        level = next((LEVEL[self.tax[g][1]] for g in line[k:] if self.tax[g][1] in LEVEL), 99)
        return level <= LEVEL['class']

    def __call__(self, o, entry):
        """(id of the organism or 0, is the name the same as well?) for an entry and the number that it has there."""
        o, names, there = self.same.get(o, o), self.called.get(entry, set()), self.told.get(entry)
        mine = self.names(o) if o in self.here else set()
        # The names of species are trusted. A genus has to fit, unless both numbers lead to it.
        other = lambda x, alike: not (alike and (' ' in self.tax[x][0] or o == there)) and (self.around.another(entry, x) or not alike and not self.near(entry, x))
        if mine and not names or names & mine:
            if not other(o, bool(names)):
                return o, bool(names)
            mine = set()
        if there and not other(there, bool(names & self.names(there))):
            return there, True
        known = entry in self.told and not there            # the tree does not have what its number in the Catalogue of Life stands for
        fit = lambda some: {x for x in some if not known and self.fits(o, x, entry)}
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
        if not mine or names & self.accepted and mine & self.accepted or other(o, False):         # two different species
            return 0, False
        return o, False

    def best(self, entry, found):
        """An entry has several numbers, and they can lead to different organisms. Which of them is it about? found: id -> is the name the same as well?
        Returns more than one only if one of them holds the others: an article can be about a genus and its only species."""
        names, words = self.called.get(entry, set()), lambda some: {self.key(n).split(' ')[-1] for n in some}
        order = lambda x: (self.around.another(entry, x), not found[x], not plain(self.tax[x][0]) in names, not words([plain(self.tax[x][0])]) & words(names),
                           self.around.level(entry, x))
        first = min(found, key=order)
        return [x for x in found if x == first or self.inside(x, first) or self.inside(first, x)]


def wikidata_groups(entries):
    """What Wikidata calls these entries, and the groups that it puts around them: entry -> names, and entry -> names of the groups, from small to large."""
    number = lambda i: int(i.rpartition('/Q')[2])
    up, more, need, todo = {}, collections.defaultdict(list), set(), {number(i) for i in entries}
    with open(raw('items', 'parent.csv'), encoding='utf8') as f:
        next(f)
        for line in f:
            a, _, b = line.rstrip().partition(',')
            a, b = a.rpartition('/Q')[2], b.rpartition('/Q')[2]
            if a.isdigit() and b.isdigit() and up.setdefault(int(a), int(b)) != int(b):
                more[int(a)].append(int(b))
    above = lambda q: [up[q], *more.get(q, ())] if q in up else []
    while todo:
        todo = {b for a in todo for b in above(a)} - need
        need |= todo
    called, name = collections.defaultdict(set), collections.defaultdict(list)
    with open(raw('items', 'name.csv'), encoding='utf8', newline='') as f:
        for i, n in csv.reader(f):
            if i in entries:
                called[i].add(plain(n))
            if i != 'i' and number(i) in need:
                name[number(i)].append(n)
    lines = {}

    def around(q):
        """Groups around one group, and the group itself."""
        if q not in lines:
            out, seen, todo = [], set(), [q]
            while todo:
                a = todo.pop(0)
                if a not in seen:
                    seen.add(a)
                    out += name.get(a, ())
                    todo += above(a)
            lines[q] = tuple(dict.fromkeys(out))
        return lines[q]
    return called, {i: tuple(dict.fromkeys(n for b in above(number(i)) for n in around(b))) if number(i) in more else around(up[number(i)])
                    for i in entries if number(i) in up}


def fossil_entries():
    """The fossil database has a number for every rank and genus that something was ever placed in: Theropoda has one as a suborder, too.
    Number -> the number that counts, if the name is the same, and that number -> all names that it stands for. Not a name that only leads to a larger group,
    because nobody knows what it is: the footprint Koreanosauripus is no other name of the sauropods, and the Archaeopterygidae are only a part of the Avialae."""
    counts, called = {}, collections.defaultdict(set)
    for r in rows('pbdb_taxa.csv'):
        if r['accepted_no']:
            if 'nomen' not in r['difference'] and 'invalid' not in r['difference']:
                called[int(r['accepted_no'])].add(plain(r['taxon_name']))
            if r['taxon_name'] == r['accepted_name']:
                counts[int(r['taxon_no'])] = int(r['accepted_no'])
    return counts, called


def fossil_lines(fossils):
    """The fossils and their groups in the form of the living ones: id -> (name, rank, '', '', id of the group around it)."""
    out = {i: ({'Animalia': 'Metazoa', 'Plantae': 'Archaeplastida'}.get(x[0], x[0]), x[1], '', '', x[2]) for i, x in Groups(fossils['groups']).g.items()}
    out.update((i, (x[0], 'species', '', '', x[1])) for i, x in fossils['species'].items())
    return out


def is_about(names, ours):
    """Is an entry of Wikidata with these names about the fossil that we call so? A few numbers of the fossil database are wrong there: the one of
    the sauropods stands at the footprint Koreanosauripus. Names differ by a typing mistake, by the genus, or because one is the only species of the other."""
    alike = lambda a, b: difflib.SequenceMatcher(None, a, b).ratio() > .8
    for (genus, _, word), (our_genus, _, our_word) in ((n.partition(' '), x.partition(' ')) for n in names for x in ours):
        if word and our_word:
            if stem(word) == stem(our_word) or alike(genus, our_genus) and alike(word, our_word):
                return True
        elif alike(genus, our_genus):
            return True
    return False


def of_one_only(common, titled, tax):
    """NCBI often gives a genus the name of its best-known species: "bobcats" for Lynx. Returns genus -> names that belong to one of its species. That is so if
    Wikipedia has the article about this species under the name, and the name fits only half of the species with everyday names, or even fewer: the lynx of Canada
    is no bobcat. But "onion" is right for the genus Allium, although leek and garlic are in it: most of its species are called onions of some kind.
    Families are left alone, because their names say what most of them are: "flying gurnards" is also the name of the best-known one.
    common: ids of organisms and groups -> their everyday names, titled: ids of organisms -> everyday title of their article."""
    form = lambda n: key(plural(n)).replace(' ', '').replace('gray', 'grey')

    def genera(o):
        line = []
        while o in tax and o not in line:
            line.append(o)
            if tax[o][1] == 'genus':
                break
            o = tax[o][4]
        return [g for g in line if tax[g][1] in ('genus', 'subgenus') and g in common]
    members, titles, out = collections.defaultdict(list), collections.defaultdict(set), collections.defaultdict(set)
    for o, names in common.items():
        if tax[o][1] == 'species':
            for g in genera(o):
                members[g].append([form(x) for x in names])
    for o, n in titled.items():
        for g in genera(o):
            titles[g].add(form(n))
    for g, some in members.items():
        for n in common[g]:
            if form(n) in titles[g] and 0 < sum(any(form(n) in x for x in names) for names in some) <= len(some) / 2:
                out[g].add(n)
    return dict(out)


def main():
    living, fossils, split = load('living'), load('fossils'), load('split_groups')
    tax = read_taxonomy(living['same'])
    tax.update(load('taxonomy'))
    here = {int(l[3:]) for l in living['label'] if l.startswith('ott')} | set(split)
    now = lambda o: living['same'].get(o, o)                # other lists may know a species by the number of an older name
    kingdoms = {}

    def kingdom(o):
        if o not in kingdoms:
            kingdoms[o] = tax[o][0] if tax[o][0] in CODES else kingdom(tax[o][4]) if tax[o][4] else ''
        return kingdoms[o]
    by_name = collections.defaultdict(list)
    for o in here:
        by_name[tax[o][0]].append(o)
    by_older = {x: by_name[name] for x, name in owners(living['also'], by_name).items()}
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

    title, links, entry = {}, collections.Counter(), {}      # Wikipedia page, number of languages, and entry in Wikidata
    number, numbers, told = lambda text: int(text) if text.isdigit() else 0, load('catalogue_numbers'), {}
    for r in rows('wikidata', 'enwiki_col.csv'):
        if r['col'] in numbers:
            told[r['i']] = told.get(r['i']) or numbers[r['col']]
    pages = [*((number(r['ott']), r) for r in rows('wikidata', 'enwiki_ott.csv')), *((numbers.get(r['col'], 0), r) for r in rows('wikidata', 'enwiki_col.csv'))]
    crosses = {plain(tax[o][0]): o for o in map(ott, (living['label'][v] for v in living['crosses']))}          # few lists have a number for a cross
    pages += [(crosses[plain(r['name'])], r) for r in rows('wikidata', 'crosses.csv') if plain(r['name']) in crosses]
    # Some have no number there but the one in the fossil database, such as the pygmy hippopotamus and the kakapo. Then the name tells what it is about.
    numbered, extinct = {r['i'] for _, r in pages}, fossils['groups'].keys() | fossils['species'].keys()
    pages += [(0, r) for r in rows('wikidata', 'pbdb.csv') if r['i'] not in numbered and int(r['pbdb']) not in extinct]
    english = list(rows('wikidata', 'english.csv'))
    called, around = wikidata_groups({r['i'] for _, r in pages} | {r['i'] for r in english} | {r['i'] for f in ('pbdb.csv', 'fossilwiki.csv') for r in rows('wikidata', f)})
    lists = load('catalogue_of_life')
    meant, claims, best = Meant(tax, here, living['same'], living['also'], lists['col'].keys(), called, {r['i']: r['title'] for _, r in pages}, lists['lower'],
                                told, around), collections.defaultdict(dict), {}
    for o, r in pages:
        o, sure = meant(o, r['i'])
        if o:
            claims[r['i']].setdefault(o, (sure, int(r['links'] or 0), r['title']))
    for i, found in claims.items():
        for o in meant.best(i, {o: sure for o, (sure, *_) in found.items()}):
            best[o] = max(best.get(o, (False, -1, '', '')), (*found[o], i))
    log('entries that lead to several organisms', sum(len(found) > 1 for found in claims.values()))
    for o, (_, n, name, i) in best.items():
        title['ott', o], links['ott', o], entry['ott', o] = name, n, i
    kept = {**{i: x[0] for i, x in fossils['groups'].items()}, **{i: x[0] for i, x in fossils['species'].items()}}
    named = collections.defaultdict(list)
    for i, n in kept.items():
        named[n].append(i)
    alike = collections.defaultdict(list)
    for i, x in fossils['species'].items():
        alike[spelling(plain(x[0]))].append(i)
    counts, older = fossil_entries()
    places, others = Around(fossil_lines(fossils), around, called), []          # others: articles about another organism of the same name
    found = []
    for r in rows('wikidata', 'pbdb.csv'):
        i, names = counts.get(int(r['pbdb']), int(r['pbdb'])), called.get(r['i'], set())
        if i in kept and is_about({*names, re.sub(r' \(.*', '', r['title'])}, {plain(kept[i]), *older[i]}):
            if places.another_fossil(r['i'], i):
                others.append((i, r['title']))
            else:
                found.append((i != int(r['pbdb']), -int(r['links'] or 0), kept[i] not in names, i, r))
    for *_, i, r in sorted(found, key=lambda x: x[:3]):     # the number that counts comes first, then the page in most languages
        if ('pbdb', i) not in title:
            links['pbdb', i], title['pbdb', i], entry['pbdb', i] = int(r['links'] or 0), r['title'], r['i']
    alias = collections.defaultdict(list)
    for r in rows('wikidata', 'fossilwiki.csv'):
        t = named.get(r['name'])
        if not t and ' ' in r['name']:                       # Mosasaurus hoffmanni and Mosasaurus hoffmannii
            t = alike.get(spelling(r['name']))
            if t and len(t) == 1:
                alias['pbdb', t[0]].append(r['name'])
        if t and len(t) == 1 and ('pbdb', t[0]) not in title and places.another_fossil(r['i'], t[0]):
            others.append((t[0], r['title']))
        elif t and len(t) == 1 and ('pbdb', t[0]) not in title:
            links['pbdb', t[0]] = int(r['links'] or 0)
            title['pbdb', t[0]] = r['title']
            entry['pbdb', t[0]] = r['i']
    log('articles about another organism with the name of a fossil', len(others), [f'{kept[i]} {i}: {t}' for i, t in others][:12])
    # Some living groups have a page only through the number in the fossil database, such as the elms, the moas and the New World monkeys.
    graft, given = load('graft'), {i for (w, _), i in entry.items() if w == 'ott'}
    joined = [(i, ott(living['label'][v])) for i, v in graft['spot'].items()]
    joined = [(i, o) for i, o in joined if o and tax[o][0] == kept[i]] + [(i, by_name.get(kept[i], [ott(living['label'][v])])[0]) for v, (i, _) in graft['ages'].items()]
    for i, o in joined:
        if ('pbdb', i) in title and ('ott', o) not in title and entry['pbdb', i] not in given:
            links['ott', o], title['ott', o], entry['ott', o] = links['pbdb', i], title['pbdb', i], entry['pbdb', i]
            given.add(entry['ott', o])
    log('with an English Wikipedia page: living', sum(1 for w, _ in title if w == 'ott'), 'extinct', sum(1 for w, _ in title if w == 'pbdb'))

    titles = {t: tidy(name) for t, name in title.items()}
    titles = {t: n for t, n in titles.items() if n}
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
    of_catalogue, known, foreign = catalogue_names(small, here, set(titles.values()))
    for n, names in grin_names().items():
        for o in by_name.get(n) or by_older.get(n, ()):
            if tax[o][1] in SMALL and kingdom(o) == 'Archaeplastida':
                found['grin']['ott', o] = names if n in by_name else [*found['grin'].get(('ott', o), ()), *names]
    for n, names in sorted(of_catalogue.items(), key=lambda x: not isinstance(x[0], int) and x[0][0] not in by_name):           # those of older names come last
        some = [n] if isinstance(n, int) else bearers(by_name.get(n[0]) or by_older.get(n[0], ()), n[1], lambda o: CODES.get(kingdom(o), ''))
        for o in some:
            # A new animal can share its name with a plant. Names of the Catalogue go to such a one by its id alone.
            if tax[o][1] in SMALL and (o == n or o < CATALOGUE):
                found['catalogue of life'].setdefault(('ott', o), []).extend(names)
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
    words = collections.Counter(w for table in found.values() for names in table.values() for n in names for w in WORD.findall(n.lower()))
    latin = {t for t, n in titles.items() if key(n) not in backed[t] and
             is_latin(n, *(tax[t[1]][:2] if t[0] == 'ott' else fossils['groups'].get(t[1], (kept[t[1]], 'species'))[:2]), called.get(entry[t], ()), known, words)}
    plainly = {t for t, n in titles.items() if t not in latin and not is_scientific(n, key(n) in backed[t])}
    everyday = collections.Counter(w for t in plainly for w in re.findall(r"[a-z']+", ' '.join(titles[t].split(' ')[1:])))
    users = collections.defaultdict(list)
    for t, n in titles.items():
        # "Tapir" and "Florida panther" could pass for scientific names too, but "tapir" and "panther" are everyday words.
        if t in plainly or t not in latin and everyday[n.split(' ')[-1].lower()] >= 2 and n not in own_names(t) and not is_scientific(n, True):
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
    species = collections.Counter(tax[o][0].split(' ')[0] for o in here if tax[o][1] == 'species')
    for t in {t for x in found.values() for t in x} | set(hand):
        own = tax[t[1]] if t[0] == 'ott' else fossils['groups'].get(t[1]) or (kept[t[1]], 'species')
        is_small = own[1] in SMALL
        seen, pool = {key(own[0])} | {key(n) for n in living['also'].get(own[0], ())}, []
        science = {bare_letters(x) for x in (own[0], *called.get(entry.get(t), ()))}
        if t in hand:
            seen |= {key(x) for x in hand[t]['wrong'].split('; ')}
        for i, w in enumerate(order):
            for k, n in enumerate(found[w].get(t, ())):
                n = tidy(n)
                votes = sum(any(key(tidy(x)) == key(n) for x in found[o].get(t, ())) for o in order)
                if is_small and (is_form(n, scientific) or is_genus_alone(n, own[0], w, votes, species, living['also'].get(own[0], ()))):
                    continue
                if w not in ('wikipedia', 'ncbi') and is_chinese(n) or w == 'ncbi other' and key(n) in foreign and votes < 2:        # "Elster" is German
                    continue
                if w in ('wikipedia', 'wikidata') and bare_letters(n) in science:      # "Tephromela" is only the scientific name again
                    continue
                if n and key(n) not in seen and (is_small or key(plural(n)) not in seen) and (not SCIENTIFIC.match(n) or is_small and w != 'wikipedia') and (w == 'wikipedia' or not is_scientific(n, True)):
                    seen.add(key(n))
                    same = [tidy(x) for o in order for x in found[o].get(t, ()) if key(tidy(x)) == key(n)]
                    if w != 'wikipedia':            # "broad-bean" and "broad bean": the way most lists write it
                        n = min(same, key=lambda x: (-sum(y.lower() == x.lower() for y in same), x.count('-')))
                    n = casing(n)
                    if w == 'wikipedia' and not is_small:
                        n = plural(n)
                    n = re.sub('[^ʻ]', lambda m: m[0].upper(), n, count=1)
                    first_choice = w == ('wikipedia' if is_small else 'ncbi')
                    pool.append((not first_choice, -votes if is_small else 0, i, k, n, w))
        pool.sort()
        names, where = [x[4] for x in pool], pool[0][5] if pool else ''
        if own[1] in LOW:
            names = without_lists(names)
        if not is_small and len(names) > 1:         # "Tonguefishes" is enough, no need for "Tonguefish" too
            names = names[:1] + [n for n in names[1:] if key(plural(n)) != key(names[0])]
        if t in hand and hand[t]['common']:
            name = hand[t]['common']
            names, where = [name] + [n for n in names if key(n) != key(name)], 'hand'
        names = [n for i, n in enumerate(names) if key(n) not in {key(x) for x in names[:i]}]
        if names:
            common[t], origin[t] = names[:MOST], where
    alone = of_one_only({t[1]: names for t, names in common.items() if t[0] == 'ott'}, {t[1]: x[0] for t, x in found['wikipedia'].items() if t[0] == 'ott' and tax[t[1]][1] in LOW}, tax)
    for g, names in alone.items():
        if origin['ott', g] not in ('hand', 'wikipedia'):
            common['ott', g] = [n for n in common['ott', g] if n not in names]
            if not common['ott', g]:
                del common['ott', g], origin['ott', g]
    log('groups with the name of only one of their species', len(alone))
    while True:
        shared = collections.defaultdict(list)
        for t, names in common.items():
            if t[0] == 'ott' and origin[t] not in ('wikipedia', 'hand') and tax[t[1]][1] in (SMALL if origin[t] != 'ncbi' else ('species',)):
                shared[key(names[0])].append(t)
        many = [t for things in shared.values() if len(things) >= 5 for t in things]
        if not many:
            break
        for t in many:                                       # its next name can be one that many share too
            common[t] = common[t][1:]
            if not common[t]:
                del common[t], origin[t]
    log('with a common name', len(common), dict(collections.Counter(origin.values())))
    for i, a in fossils['alt'].items():
        alias['pbdb', i] += a
    genera = collections.Counter(titles[t].split(' ')[0] for t in latin)
    for t in latin:
        name, entrys = tax[t[1]][0] if t[0] == 'ott' else kept[t[1]], called.get(entry[t], ())
        if titles[t] not in scientific and (titles[t] in known or titles[t] in entrys or genera[titles[t].split(' ')[0]] >= 3) and is_other_name(titles[t], name):
            alias[t].append(titles[t])                       # Wikipedia's scientific name: the search finds it too
    save('names', dict(common=common, origin=origin, links=dict(links), title=title, alias=dict(alias)))


if __name__ == '__main__':
    main()
