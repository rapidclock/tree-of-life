"""Facts about extinct organisms from the Paleobiology Database, used by facts.py: what their fossils and the rock around them
tell, measured sizes, and how they lived. Its records are matched by their number. Names only play a role for the extinct species
that the tree has from another list, such as the woolly mammoth and the dodo.
"""
import csv
import math
import re
import statistics
from bisect import bisect_right
from collections import Counter, defaultdict
from functools import cache
from itertools import combinations

import pandas as pd

from common import curated, log, raw
from finds import read_finds
from fossils import UNSURE, listed_twice
from status import plain

csv.field_size_limit(1 << 24)


@cache
def from_another_list(t):
    """Position -> number in the Paleobiology Database, for the extinct species that the tree has from another list. The name, now or before, has to belong to
    one accepted species of the database that is not on the tree itself, in the same phylum, and in the same class if the tree has this class."""
    taxa = pd.read_csv(raw('pbdb_taxa.csv'), usecols=['taxon_no', 'accepted_no', 'accepted_name', 'accepted_rank', 'phylum', 'class'], low_memory=False)
    taxa = taxa[(taxa.taxon_no == taxa.accepted_no) & taxa.accepted_rank.isin(['species', 'subspecies'])]
    called, shown, found = defaultdict(set), set(t.id), {}
    for n, name, phylum, group in zip(taxa.taxon_no, taxa.accepted_name, taxa.phylum, taxa['class']):
        called[plain(name)].add((n, phylum, group))
    for i in range(t.count):
        if t.tip[i] and t.gone[i] and not t.id[i].startswith('p'):
            some = next((called[name] for name in (t.name[i], *t.older[i]) if name in called), ())
            around = {name for name, _ in t.around(i)}
            fits = [n for n, phylum, group in some if f'p{n}' not in shown and phylum in around and (group in around or group not in t.groups)]
            if len(some) == len(fits) == 1:
                found[i] = fits[0]
    log(f'  extinct species from another list that are in the database: {len(found)}')
    return found


def number(t, i):
    """The number of a point in the Paleobiology Database, or None."""
    return int(t.id[i][1:]) if t.id[i].startswith('p') else from_another_list(t).get(i)


def members(t):
    """Number in the Paleobiology Database -> position, for the organisms that it knows."""
    return {n: i for i in range(t.count) if t.tip[i] and (n := number(t, i))}


@cache
def one_species():
    return listed_twice(pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False).drop_duplicates('taxon_no'))


def in_use(numbers, where):
    """The finds of a species that the database lists twice belong to the one entry that the tree shows."""
    shown = {}
    for some in one_species():
        here = [n for n in some if n in where]
        if len(here) == 1:
            shown.update((n, here[0]) for n in some)
    return numbers.map(lambda n: shown.get(n, n))


# ---- the rock around the fossils -----------------------------------------------------------------------------------

# The database's words for the place where a layer of rock formed, put together as on its own website. It says where the
# remains were buried. A river or a current can have carried them there.
PLACES = {
    'reef': ['reef, buildup or bioherm', 'perireef or subreef', 'platform/shelf-margin reef', 'slope/ramp reef', 'intrashelf/intraplatform reef', 'basin reef'],
    'shallow': ['shallow subtidal indet.', 'open shallow subtidal', 'shoreface', 'foreshore', 'delta front', 'sand shoal'],
    'shelf': ['transition zone/lower shoreface', 'deep subtidal shelf', 'deep subtidal indet.', 'deep subtidal ramp', 'offshore', 'offshore shelf', 'offshore ramp', 'offshore indet.', 'prodelta'],
    'deep': ['slope', 'basinal (carbonate)', 'basinal (siliceous)', 'basinal (siliciclastic)', 'deep-water indet.', 'submarine fan'],
    'edge': ['marginal marine indet.', 'estuary/bay', 'lagoonal', 'lagoonal/restricted shallow subtidal', 'peritidal', 'paralic indet.', 'interdistributary bay'],
    'coast': ['coastal indet.'],
    'sea': ['marine indet.', 'carbonate indet.'],
    'delta': ['deltaic indet.', 'delta plain', 'fluvial-deltaic indet.'],
    'river': ['fluvial indet.', '"channel"', 'channel lag', 'coarse channel fill', 'fine channel fill', '"floodplain"', 'wet floodplain', 'dry floodplain', 'crevasse splay', 'levee', 'alluvial fan'],
    'freshwater': ['fluvial-lacustrine indet.'],
    'lake': ['lacustrine indet.', 'lacustrine - large', 'lacustrine - small', 'pond', 'crater lake', 'lacustrine deltaic indet.', 'lacustrine delta plain', 'lacustrine delta front', 'lacustrine prodelta',
             'lacustrine interdistributary bay'],
    'swamp': ['mire/swamp'],
    'cave': ['cave', 'fissure fill', 'karst indet.', 'sinkhole'],
    'wind': ['eolian indet.', 'dune', 'interdune', 'loess'],
    'ice': ['glacial'],
    'tar': ['tar'],
    'spring': ['spring'],
    'land': ['terrestrial indet.'],
}
PLACE = {word: code for code, words in PLACES.items() for word in words}
WIDE = {'sea': {'reef', 'shallow', 'shelf', 'deep', 'edge', 'coast'}, 'land': {'river', 'freshwater', 'lake', 'swamp', 'cave', 'wind', 'ice', 'tar', 'spring', 'delta'}, 'freshwater': {'river', 'lake'}}
LAYER = re.compile(r"[A-ZÀ-Ž][\w'’.\- /&]*")
# Some entries are a place in a row of layers or the code of a unit, not the name of a formation.
NO_NAME = re.compile(r'Lower|Middle|Upper|Unknown|Unnamed.*|.*\b[Uu]nit\b.*|[A-Z]+\d.*|.*\d')
SHORT = [(r'\bMt\.Lst\.', 'Mountain Limestone'), (r'\bLst?\.?$', 'Limestone'), (r'\bss\. & sh\.', 'Sandstone and Shale'), (r'\s+(Fm\.?|Formation)$', ''), (r'\.$', ''),
         (r'\bLime?stone?\b', 'Limestone'), (r'\bSandstone?\b', 'Sandstone'), (r'\b([A-Z])([A-Z])(?=[a-z]{3})', lambda m: m[1] + m[2].lower())]  # slips such as "RIver"


def layer_name(text):
    """The name of a rock formation as people write it, or nothing."""
    name = text.strip()
    for short, full in SHORT:
        name = re.sub(short, full, name)
    return name if LAYER.fullmatch(name) and not NO_NAME.fullmatch(name) else ''


ROCK = re.compile(r' (limestone|shale|marl|sandstone|sand|clay|chalk|dolomite|dolostone|mudstone|siltstone|conglomerate|slate|bed|group)s?$')


def one_name(layers):
    """Counts of formations. One formation can stand there in two ways, such as "Wheeler" and "Wheeler Shale", and counts once then."""
    ways = defaultdict(Counter)
    for name, count in layers.items():
        ways[name.casefold().replace('’', "'")][name] += count
    total = {name: sum(w.values()) for name, w in ways.items()}
    for short in sorted(total):
        longer = [name for name in total if name != short and ROCK.sub('', name) == short]
        if longer:
            total[max(longer, key=lambda name: (total[name], name))] += total.pop(short)
    return Counter({max(ways[name], key=lambda way: (ways[name][way], way)): count for name, count in total.items()})


# Collections of animals and plants in hardened tree resin. Copal Urco is a town.
# In the last three places the word is about something else: a road, a bone bed near a museum, and a company that digs for it.
AMBER, COPAL, BALTIC = re.compile(r'\bamber\b', re.I), re.compile(r'\bcopal\b(?! urco)|gum anim|résine anim', re.I), re.compile(r'\bbaltic amber\b', re.I)
NO_RESIN = {'91226', '165694', '211298'}


# Sites with fossil birds that the database calls marine by mistake: eight of one study of pelicans, half of them in the middle of Australia, and Te Ana Titi, a cave.
NOT_AT_SEA = {'176421', '176423', '176428', '176429', '176431', '176432', '176433', '176434', '176274'}


def collections(*columns):
    """Some columns of the database's list of places where fossils were found, and what resin they were found in, if any."""
    found = pd.read_csv(raw('pbdb_colls.csv'), usecols=['collection_no', 'collection_name', 'collection_aka', *columns], dtype=str, low_memory=False, skiprows=top('pbdb_colls.csv'), keep_default_na=False)
    names = found.collection_name + ' | ' + found.collection_aka
    found['resin'] = ['' if n in NO_RESIN else 'baltic' if BALTIC.search(x) else 'amber' if AMBER.search(x) else 'copal' if COPAL.search(x) else '' for n, x in zip(found.collection_no, names)]
    return found


def on_land():
    """Numbers of what the database calls organisms of the land or of fresh water, and not also of the sea."""
    with open(raw('pbdb_ecospace.csv'), encoding='utf8') as f:
        return {int(r['accepted_no']) for r in csv.DictReader(f) if r['orig_no'] == r['accepted_no'] == r['taxon_no'] and set(r['taxon_environment'].split(',')) <= {'terrestrial', 'freshwater'}}


def rock(facts, t):
    """Where the remains were buried, and in which rock formations. Only finds whose name is sure count, if there are any."""
    places = collections('formation', 'environment', 'max_ma')
    setting = {int(n): PLACE.get(e) for n, e in zip(places.collection_no, places.environment) if e and n not in NOT_AT_SEA}
    # Many sites of the last 2.6 million years are called marine although they are on land, such as a cave in Portugal and a river near Smolensk. Others, in the
    # North Sea, were land when the animals died. So this word says nothing about the remains of land animals there.
    young, ashore = {int(n) for n, e, old in zip(places.collection_no, places.environment, places.max_ma) if PLACE.get(e) == 'sea' and float(old) <= 2.6}, on_land()
    unknown = Counter(e for e in places.environment if e and e not in PLACE)
    if unknown:
        log('  surroundings without words:', dict(unknown))
    layer = {int(n): name for n, f in zip(places.collection_no, places.formation) if (name := layer_name(f))}
    resin = {int(n): 'copal' if r == 'copal' else 'amber' for n, r in zip(places.collection_no, places.resin) if r}
    where = members(t)
    finds = read_finds('collection_no', 'accepted_no', 'primary_reso', 'species_reso')
    finds['accepted_no'] = in_use(finds.accepted_no, where)
    finds = finds[finds.accepted_no.isin(where)]
    unsure = finds.primary_reso.isin(UNSURE) | finds.species_reso.isin(UNSURE)
    sure, doubtful = defaultdict(set), defaultdict(set)
    for n, c, u in zip(finds.accepted_no.astype(int), finds.collection_no.astype(int), unsure):
        (doubtful if u else sure)[n].add(c)
    for n, i in where.items():
        sites = sure.get(n) or doubtful.get(n, set())
        kinds = Counter(filter(None, (resin.get(c) or setting.get(c) for c in sites if c not in young or n not in ashore)))
        for wide, closer in WIDE.items():                       # "the sea" adds nothing next to "a reef"
            if kinds.keys() & closer:
                kinds.pop(wide, None)
        total = sum(kinds.values())
        said = [(code, count) for code, count in kinds.most_common() if count >= .1 * total][:3]
        facts.add(i, 'buried', ('most:' if len(kinds) > 1 and said and said[0][1] >= .75 * total else '') + ','.join(code for code, _ in said), 'p')
        # A name that stands for few of the sites can be a mistake, and a formation that is rarely noted says little.
        layers = one_name(Counter(layer[c] for c in sites if c in layer))
        named = sum(layers.values())
        if named >= .5 * len(sites):
            often = [name for name, count in sorted(layers.items(), key=lambda x: (-x[1], x[0])) if count >= .1 * named][:3]
            facts.add(i, 'layers', ';'.join(often) + (';+' if often and len(layers) > len(often) else ''), 'p')


def top(file):
    """Lines before the header. The database puts warnings there."""
    with open(raw(file), encoding='utf8') as f:
        return next(n for n, line in enumerate(f) if re.match(r'"\w+_no",', line))


# ---- the fossil that the name belongs to ---------------------------------------------------------------------------

# What the name-bearing fossil is, in the database's words, for each group that can have such a part. A few records have a part
# that the group does not have, such as a skull for a snail. They and words such as "other" are left out.
SHELLS = ['shell', 'partial shell', 'valve']
REMAINS = [
    ('Vertebrata', 'subphylum', ['skeleton', 'partial skeleton', 'skull', 'partial skull', 'mandible', 'maxilla', 'tooth', 'teeth', 'vertebrae', 'limb element', 'limb elements', 'postcrania', 'osteoderm',
                                 'dermal scale', 'claw', 'otolith', 'egg', 'footprint']),
    ('Testudinata', 'unranked clade', ['carapace', 'shell', 'partial shell']), ('Mammalia', 'class', ['carapace']),
    ('Arthropoda', 'phylum', ['exoskeleton', 'cephalon/head', 'cephalothorax', 'pygidium', 'thorax', 'abdomen', 'appendages', 'carapace', 'claw', 'nymph']),
    ('Insecta', 'class', ['forewing', 'hindwing', 'wing', 'tegmen', 'elytra', 'egg']), ('Cirripedia', 'infraclass', SHELLS), ('Ostracoda', 'class', [*SHELLS, 'test']),
    ('Mollusca', 'phylum', SHELLS), ('Brachiopoda', 'phylum', SHELLS), ('Hyolitha', 'phylum', SHELLS), ('Tentaculita', 'class', SHELLS), ('Foraminifera', 'phylum', ['test', 'shell']),
    ('Echinodermata', 'phylum', ['test', 'calyx', 'stem ossicles', 'skeleton', 'partial skeleton']), ('Cnidaria', 'phylum', ['skeleton', 'partial skeleton']), ('Porifera', 'phylum', ['skeleton', 'partial skeleton']),
    ('Embryophyta', '', ['leaf', 'wood', 'seed/fruit', 'flower', 'stem', 'root', 'cuticle', 'megaspore', 'microspore', 'multi organs', 'seed repro', 'non-seed repro']),
]
# A more exact word, if the details of a part are only this.
BONES = ['humerus', 'femur', 'tibia', 'tarsometatarsus', 'tibiotarsus', 'coracoid', 'scapula', 'ulna', 'radius', 'carpometacarpus']
EXACT = {
    'cephalon/head': {'cranidium': 'cranidium'}, 'microspore': {'pollen grain': 'pollen', 'spore': 'spore'}, 'seed repro': {'pollen grain': 'pollen'}, 'non-seed repro': {'spore': 'spore'}, 'nymph': {'larva': 'larva', 'pupa': 'pupa'},
    'shell': {'articulated shell': 'whole shell', 'conjoined shell': 'whole shell', 'conjoined valves': 'whole shell'}, 'limb element': {bone: bone for bone in BONES},
    'skeleton': {'complete skeleton': 'complete skeleton', 'nearly complete skeleton': 'nearly complete skeleton', 'skull and partial skeleton': 'skull and partial skeleton'}, 'skull': {'nearly complete skull': 'nearly complete skull'},
}
ONLY_EXACT = {'seed repro', 'non-seed repro'}                # without details these say nothing that a reader could picture
GIRDLE = re.compile(r'scapul|coracoid|ili(um|a|ac)|pelvi|pubi|ischi|sacr|stern|clavic|furcul|girdle', re.I)


def country(code, latitude):
    """Ascension, Saint Helena and Tristan da Cunha are far apart but share the code SH. Two of them also have a code of their own."""
    return 'GB' if code == 'UK' else code if code != 'SH' else 'AC' if float(latitude) > -12 else 'TA' if float(latitude) < -30 else code


def types(facts, t):
    """The name-bearing fossil: what it is, and the region and country that it comes from."""
    regions = {(r['country'], r['name']): r['english'] for r in curated('regions.csv')}
    places = collections('cc', 'state', 'lat')
    resin = {n: r for n, r in zip(places.collection_no, places.resin) if r}
    # Its own codes for the oceans, O1 to O7, are left out. Most pieces of Baltic amber are listed under Kaliningrad, where much
    # of it is mined. But nobody noted where around the Baltic Sea they were found.
    land = {n: ('BALTIC', '') if r == 'baltic' else (country(c, y), regions.get((c, s.strip()), ''))
            for n, c, s, y, r in zip(places.collection_no, places.cc, places.state, places.lat, places.resin) if r == 'baltic' or re.fullmatch('[A-Z]{2}', c)}
    where, can = members(t), [(*t.within(name, rank), set(parts)) for name, rank, parts in REMAINS]
    odd = 0
    with open(raw('pbdb_types.csv'), encoding='utf8') as f:
        for r in csv.DictReader(f):
            if not r['orig_no'] == r['accepted_no'] == r['taxon_no'] or int(r['taxon_no']) not in where:
                continue
            i, part = where[int(r['taxon_no'])], r['type_body_part']
            if part and not any(a <= i < b and part in parts for a, b, parts in can):
                odd += 1
                part = ''
            exact = EXACT.get(part, {}).get(re.sub(r'^(left|right) ', '', r['part_details'].strip().lower()))
            if part in ONLY_EXACT or part.startswith('limb element') and GIRDLE.search(r['part_details']):
                part = ''
            part = exact or part
            if r['type_locality'] in resin:
                part = f"{part} in {'copal' if resin[r['type_locality']] == 'copal' else 'amber'}".strip()
            where_from, region = land.get(r['type_locality'], ('', ''))
            facts.add(i, 'type', '|'.join((part, region, where_from)) if part or where_from else None, 'p')
    log(f'  name-bearing fossils: {odd:,} parts left out, because they do not fit the group')


# ---- measured sizes ------------------------------------------------------------------------------------------------

TEETH = {'m1': ['m1', 'Lower m1'], 'M1': ['M1', 'Upper M1'], 'm2': ['m2', 'Lower m2'], 'M2': ['M2', 'Upper M2'], 'p4': ['p4', 'Lower p4'], 'P4': ['P4', 'Upper P4'], 'm3': ['m3', 'Lower m3'], 'M3': ['M3', 'Upper M3']}
LIMBS = {'femur': ['femur'], 'humerus': ['humerus'], 'tibia': ['tibia'], 'tibiotarsus': ['tibiotarsus'], 'tarsometatarsus': ['tarsometatarsus'], 'ulna': ['ulna'], 'radius': ['radius'], 'scapula': ['scapula']}
SHELL = {'shell': ['shell', 'valve', 'complete shell', 'left valve', 'right valve', 'articulated specimen', 'pedicle valve']}
WINGS = {'forewing': ['forewing'], 'wing': ['wing'], 'elytron': ['elytron', 'elytra'], 'tegmen': ['tegmen'], 'hemelytron': ['hemelytron'], 'hindwing': ['hindwing']}
# For each group, smaller groups first: how many parts are shown, the dimensions in the order in which they are used, and the
# parts with the database's words for them, the most telling one first.
PARTS = [
    ('Mammalia', 'class', 3, 'l', {'skull': ['skull'], **LIMBS, **TEETH}), ('Synapsida', 'subclass', 3, 'l', {'skull': ['skull'], **LIMBS, **TEETH}),
    ('Actinopterygii', 'superclass', 1, 'l', {'skeleton': ['skeleton'], 'otolith': ['otolith']}),
    ('Vertebrata', 'subphylum', 3, 'l', {'skull': ['skull'], 'carapace': ['carapace'], 'skeleton': ['skeleton'], **LIMBS}),
    ('Insecta', 'class', 2, 'l', {'body': ['body', 'exoskeleton'], **WINGS}), ('Ostracoda', 'class', 1, 'l', {'shell': ['shell', 'valve', 'carapace', 'complete caparace']}),
    ('Trilobita', 'class', 3, 'l', {'body': ['body', 'exoskeleton'], 'cephalon': ['cephalon', 'cephalon/head'], 'pygidium': ['pygidium']}),
    ('Arthropoda', 'phylum', 2, 'l', {'body': ['body', 'exoskeleton'], 'carapace': ['carapace']}),
    ('Brachiopoda', 'phylum', 1, 'wl', SHELL), ('Cephalopoda', 'class', 1, 'd', SHELL), ('Gastropoda', 'class', 1, 'L', SHELL), ('Bivalvia', 'class', 1, 'lh', SHELL), ('Mollusca', 'phylum', 1, 'l', SHELL),
    ('Foraminifera', 'phylum', 1, 'L', {'shell': ['test', 'shell']}), ('Echinodermata', 'phylum', 2, 'L', {'test': ['test'], 'calyx': ['dorsal cup', 'calyx']}), ('Bryozoa', 'phylum', 1, 'L', {'zooid': ['zooid']}),
    ('Embryophyta', '', 2, 'L', {'leaf': ['leaf'], 'pollen': ['pollen grain', 'triporate pollen'], 'spore': ['spore']}),
]
DIMENSION = {'length': 'l', 'width': 'w', 'height': 'h', 'diameter': 'd'}
# Remarks about fossils that were not measured as they are, or not whole.
UNFIT = re.compile(r'fragment|incomplet|estimat|partial|broken|missing|juvenil|immature|preserved|approx|about|circa|restor|reconstr|deform|crush|distort|compress|visible|wrong|error|minimum|at least|assum|presum|apparent|unclear|'
                   r'uncertain|doubt|possibl|probabl|larva|nymph|without|exclud|length|longest|alveol|composite|conflict|rather|\?|~', re.I)


def relatives(t, values, least):
    """For every organism with a value: the values of the others in the smallest group around it that has enough of them."""
    inside = defaultdict(list)
    for i, x in values.items():
        q = t.up[i]
        while q >= 0:
            inside[q].append(x)
            q = t.up[q]
    for i, x in values.items():
        q = t.up[i]
        while q >= 0 and len(inside[q]) <= least:
            q = t.up[q]
        if q >= 0:
            others = list(inside[q])
            others.remove(x)
            middle = statistics.median(others)
            yield i, x, others, middle, 1.4826 * statistics.median(abs(y - middle) for y in others)


def fossils_measured(t):
    """(organism, part) -> fossil -> dimension -> (average, smallest, largest, number measured, only an average is known)."""
    where = members(t)
    finds = read_finds('occurrence_no', 'primary_reso', 'species_reso', wrong=True)
    doubtful = finds.occurrence_no[finds.wrong | finds.primary_reso.isin(UNSURE) | finds.species_reso.isin(UNSURE)]
    specs = pd.read_csv(raw('pbdb_specs.csv'), usecols=['specimen_no', 'occurrence_no', 'specimen_part', 'comments', 'accepted_no'], low_memory=False)
    specs['accepted_no'] = in_use(specs.accepted_no, where)
    specs = specs[specs.accepted_no.isin(where) & specs.specimen_part.notna() & ~specs.occurrence_no.isin(doubtful) & ~specs.comments.fillna('').str.contains(UNFIT)]
    found = pd.read_csv(raw('pbdb_measurements.csv'), usecols=['specimen_no', 'n_measured', 'measurement_type', 'average', 'min', 'max'], low_memory=False)
    found = found[found.measurement_type.isin(DIMENSION)].merge(specs, on='specimen_no')
    for column in ('average', 'min', 'max', 'n_measured'):
        found[column] = pd.to_numeric(found[column], errors='coerce')
    found = found[found.average > 0]
    sorts = [(*t.within(name, rank), n, {word: part for part, words in parts.items() for word in words}) for n, (name, rank, _, _, parts) in enumerate(PARTS)]
    sort, out = {}, defaultdict(dict)
    for n, fossil, part, size, mean, low, high, many in zip(found.accepted_no.astype(int), found.specimen_no, found.specimen_part, found.measurement_type, found.average, found['min'], found['max'], found.n_measured):
        i, part = where[n], part.strip()
        if i not in sort:
            sort[i] = next(((k, words) for a, b, k, words in sorts if a <= i < b), None)
        if not sort[i]:
            continue
        k, words = sort[i]
        # Small and large letters tell lower and upper teeth apart. Elsewhere they mean nothing.
        code = words.get(part) or (None if re.fullmatch('(Upper |Lower )?[MPmp][1-4]', part) else words.get(part.lower()))
        if code:
            out[i, code].setdefault(fossil, {})[DIMENSION[size]] = (mean, mean if low != low else low, mean if high != high else high, int(many) if many >= 1 else 1, low != low and many > 1)
    return out, {i: s[0] for i, s in sort.items() if s}


def sizes(facts, t):
    """Measured sizes of the best-known parts in millimeters: "femur.l:1273-1314.5x5" is part, dimension, smallest, largest, number.

    A few values in the database are typing mistakes. So whatever does not fit the close relatives is left out, even if it may be
    a true giant or dwarf: proportions, single values far from all others of the species, and sizes outside those of the group."""
    found, sort = fossils_measured(t)
    shapes = defaultdict(lambda: defaultdict(list))
    for (i, part), fossils in found.items():
        for fossil, d in fossils.items():
            for a, b in ('lw', 'dw', 'lh', 'hw', 'dh'):
                if a in d and b in d:
                    shapes[sort[i], part, a + b][i].append((math.log10(d[a][0] / d[b][0]), fossil))
    odd = set()
    for seen in shapes.values():
        for i, _, _, middle, spread in relatives(t, {i: statistics.median(x for x, _ in v) for i, v in seen.items()}, 8):
            odd |= {fossil for x, fossil in seen[i] if abs(x - middle) > max(4.5 * spread, math.log10(2.5))}

    sizes_of, apart = defaultdict(dict), 0
    for (i, part), fossils in found.items():
        by = defaultdict(list)
        for fossil, d in fossils.items():
            if fossil not in odd:
                for dimension, value in d.items():
                    by[dimension].append(value)
        order = PARTS[sort[i]][3]
        if order == 'L':                                        # the largest of the dimensions that are usually given
            most = max(map(len, by.values()), default=0)
            order = ''.join(sorted((a for a in by if 2 * len(by[a]) >= most), key=lambda a: (-statistics.median(v[0] for v in by[a]), a)))[:1]
        dimension = next((a for a in order if a in by), None)
        if not dimension:
            continue
        values = sorted(by[dimension])
        while len(values) >= 3 and (values[-1][0] > 3.5 * values[-2][0] or values[1][0] > 3.5 * values[0][0]):
            values.pop(-1 if values[-1][0] > 3.5 * values[-2][0] else 0)
            apart += 1
        if len(values) == 2 and values[1][0] > 4 * values[0][0]:
            apart += 2
        else:
            sizes_of[sort[i], part, dimension][i] = values
    middles = {key: {i: math.log10(statistics.median(v[0] for v in values)) for i, values in seen.items()} for key, seen in sizes_of.items()}
    # Two parts of the same species, such as thigh and shin, are to each other as in its relatives. Then both are right, even if
    # the species is much larger or smaller. If they are not, one of them is wrong.
    fits, clashes = Counter(), Counter()
    for one, two in combinations(middles, 2):
        if one[0] == two[0]:
            for i, x, _, middle, spread in relatives(t, {i: middles[one][i] - middles[two][i] for i in middles[one].keys() & middles[two].keys()}, 8):
                (clashes if abs(x - middle) > max(3.5 * spread, math.log10(1.8)) else fits).update([(one, i), (two, i)])
    far = {key for key, count in clashes.items() if count > fits[key]}
    for key, seen in middles.items():
        for i, x, others, middle, spread in relatives(t, seen, 6):
            if not fits[key, i] and (max(x - max(others), min(others) - x) > math.log10(2.5) or abs(x - middle) > max(4 * spread, math.log10(3))):
                far.add((key, i))
    log(f'  sizes left out: {len(odd):,} fossils with odd proportions, {apart} values far from the others, {len(far)} sizes unlike those of relatives')

    said = defaultdict(dict)
    for key, seen in sizes_of.items():
        for i, values in seen.items():
            if (key, i) not in far:
                low, high, many = min(v[1] for v in values), max(v[2] for v in values), sum(v[3] for v in values)
                said[i][key[1]] = f'{key[1]}.{key[2]}:{low:.4g}' + (f'-{high:.4g}' if high > low else '') + f'x{many}' + ('~' if any(v[4] for v in values) else '')
    for i, parts in said.items():
        _, _, show, _, order = PARTS[sort[i]]
        shown = [part for part in order if part in parts]
        teeth = [part for part in shown if part in TEETH]
        facts.add(i, 'size', ';'.join([parts[part] for part in shown if part not in teeth[1:]][:show]), 'p')


# ---- way of life ---------------------------------------------------------------------------------------------------

# The database describes the way of life of whole groups, and every member inherits it. That is right for most families. Of the
# larger groups only those are used here whose members really lived alike. Speed and living in groups are guesses, so they are
# left out. So are land animals, fishes and insects, whose ways of life differ too much within their groups.
LIKE_A_FAMILY = {'species', 'subspecies', 'genus', 'subgenus', 'tribe', 'subtribe', 'family', 'subfamily'}
ALIKE = set("""Ammonoidea Ceratitida Goniatitida Agoniatitida Prolecanitida Clymeniida Orthocerida Belemnitida Nautilida Actinocerida Endocerida Discosorida Ascocerida Barrandeocerida
Eurypterida Phyllocarida Rhynchonellida Spiriferida Spiriferinida Orthida Strophomenida Pentamerida Atrypida Terebratulida Productidina Chonetidina Athyrididina Strophalosiidina Lyttoniidina Retziidina Koninckinidina
Billingsellida Thecideida Ambocoelioidea Rugosa Scleractinia Lithistida Agelasida Stromatoporoidea Lychniscosa Hexactinosa Lyssacinosa Reticulosa Verticillitida Hadromerida Cheilostomata Tubuliporata Monobathrida Diplobathrida Disparida
Sagenocrinida Taxocrinida Cyrtocrinida Millericrinida Encrinida Hybocrinida Dasycladales Spatangoida Clypeasteroida Cassiduloida Holasteroida Holectypoida Dentaliida Axiidea Gebiidea Neogastropoda Murchisoniina
Bellerophontida Corynexochida Redlichiida Palaeocopida Leperditicopida Graptoloidea Globigerinina Conodontophorida Radiodonta Nuculanoidea Pterioidea Pectinoidea Lucinoidea Thracioidea Pholadoidea Conoidea Eotomarioidea Cerithioidea
Seguenzioidea Rissooidea Stromboidea Ampullinoidea Acteonoidea Littorinoidea Triphoroidea Campaniloidea Calyptraeoidea""".split())
# It is used for these parts of the tree. About others, such as insects, fishes and land animals, such statements are too broad,
# and those about the strange animals of the Cambrian are often out of date.
WHERE_ALIKE = [('Mollusca', 'phylum'), ('Brachiopoda', 'phylum'), ('Echinodermata', 'phylum'), ('Cnidaria', 'phylum'), ('Porifera', 'phylum'), ('Bryozoa', 'phylum'), ('Foraminifera', 'phylum'), ('Trilobita', 'class'),
               ('Conodontophorida', 'order'), ('Graptoloidea', 'order'), ('Eurypterida', 'order'), ('Phyllocarida', 'subclass'), ('Radiodonta', 'order'), ('Palaeocopida', 'order'), ('Leperditicopida', 'order'),
               ('Axiidea', 'infraorder'), ('Gebiidea', 'infraorder'), ('Dasycladales', 'order')]
# Parts of these groups that lived in another way or may have: crinoids on driftwood or in open water, sea mats that lay loose on
# the sand, giant clams, which do not dig, and a shipworm that lives in mud. How agnostids, Ctenopyge and Cloudina lived is not known.
UNLIKE = ['Pentacrinitidae', 'Scyphocrinitidae', 'Traumatocrinidae', 'Roveacrinida', 'Lunulitidae', 'Cupuladriidae', 'Selenariidae', 'Otionellidae', 'Tridacninae', 'Kuphus', 'Agnostida', 'Ctenopyge', 'Cloudinidae']
# Snails that stay in one place, and limpets and others that can move but mostly do not. The database also says it of others.
STILL = {'Vermetidae', 'Siliquariidae', 'Calyptraeidae', 'Calyptraeoidea', 'Calyptraea', 'Crepidula', 'Hipponicidae', 'Hipponix'}
LAZY = {'Patellidae', 'Fissurellidae', 'Emarginula', 'Diodora', 'Lucapinella', 'Lucapina'}


def ranks(rows):
    """name -> its ranks. Two groups can have one name: Chondrichthyes is a class, but also a suborder that nobody uses."""
    found = defaultdict(set)
    for r in rows:
        found[r['taxon_name']].add(r['taxon_rank'])
    return found


def way(facts, t):
    """How animals without a backbone lived: on the bottom, in it, or in the water above it."""
    with open(raw('pbdb_ecospace.csv'), encoding='utf8') as f:
        rows = [r for r in csv.DictReader(f) if r['orig_no'] == r['accepted_no'] == r['taxon_no']]
    rank, where = ranks(rows), members(t)
    fits = lambda group: group in ALIKE or group in rank and rank[group] <= LIKE_A_FAMILY
    parts = [t.within(name, rank_) for name, rank_ in WHERE_ALIKE]
    unlike = [(i, bisect_right(t.number, t.last[i])) for name in UNLIKE for i, _ in t.groups[name]]
    snails, clams, corals = t.within('Gastropoda', 'class'), t.within('Bivalvia', 'class'), t.within('Anthozoa', 'class')
    trilobites, tiny = t.within('Trilobita', 'class'), t.within('Foraminifera', 'phylum')
    inside = lambda i, parts: any(a <= i < b for a, b in parts)
    for r in rows:
        i, base = where.get(int(r['accepted_no'])), r['life_habit_basis']
        if i is None or not inside(i, parts) or inside(i, unlike) or not fits(base):
            continue
        habit, moves = ({w.strip() for w in r[key].split(',') if w.strip()} for key in ('life_habit', 'motility'))
        if 'epibiont' in moves:                                 # on other living things, also on ones that swam or drifted
            continue
        on = any('epifaunal' in w for w in habit)
        said = {w for w, true in (
            ('drill', 'boring' in habit), ('bury', habit & {'infaunal', 'shallow infaunal', 'deep infaunal'}), ('half', 'semi-infaunal' in habit), ('near', 'nektobenthic' in habit), ('swim', 'nektonic' in habit),
            ('drift', 'planktonic' in habit), ('stay', on and moves & {'stationary', 'attached'}), ('sit', on and 'facultatively mobile' in moves), ('move', on and moves & {'actively mobile', 'slow-moving', 'fast-moving'})) if true}
        if on and r['motility_basis'] != base and not fits(r['motility_basis']):
            continue
        if inside(i, [trilobites]):                             # whether they crawled, dug or swam there is often not known
            said = {'bottom'} if said <= {'near', 'half', 'sit', 'move'} and said else set()
        if inside(i, [tiny]) or 'drift' in said:                # only these certainly drifted
            said &= {'drift'} if base in {'Globigerinina', 'Graptoloidea', 'Janthinidae'} else set()
        if inside(i, [snails]):
            said -= ({'stay'} if base not in STILL else set()) | ({'sit'} if base not in LAZY else set())
        elif 'sit' in said and (not inside(i, [clams, corals]) or base == 'Inoceramus') or base == 'Chlamys':
            said = set()
        if len(said) == 1:
            facts.add(i, 'way', said.pop() + ('' if base == t.name[i] else '/' + base), 'p')
