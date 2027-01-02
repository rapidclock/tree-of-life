"""Step 12. Writes the facts for the pages of organisms into site/data/facts. Run points.mjs first.

The facts come from published research databases. Each is matched by name, but only inside the group that the database is
about, and each carries the letter of its source. A value is left out when the source itself marks it as a guess, or when
independent sources disagree about it. The format is described in DATA.md.
"""
import csv
import gzip
import io
import json
import math
import os
import re
import statistics
import zipfile
from collections import Counter, defaultdict

import pandas as pd

import extinct
import pictures
import studies
import wikidata
from common import OUT, curated, log, raw
from points import Points, plain

csv.field_size_limit(1 << 24)

# letter: name, what it is used for, license, address, how to cite it
SOURCES = {
    'e': ('EltonTraits 1.0', 'food, active time and weight of birds and mammals', 'CC0', 'https://doi.org/10.1890/13-1917.1', 'Wilman and others 2014'),
    'c': ('COMBINE', 'size, pregnancy and young of mammals', 'CC BY 4.0', 'https://doi.org/10.1002/ecy.3344', 'Soria and others 2021'),
    'v': ('AVONET', 'weight and habitat of birds', 'CC BY 4.0', 'https://doi.org/10.1111/ele.13898', 'Tobias and others 2022'),
    'a': ('Amniote life-history database', 'eggs and young of birds', 'CC0', 'https://doi.org/10.1890/15-0846R.1', 'Myhrvold and others 2015'),
    'n': ('AnAge', 'longest known lives', 'CC BY 3.0', 'https://genomics.senescence.info/species/', 'Human Ageing Genomic Resources'),
    'r': ('ReptTraits', 'size, food, eggs and young of reptiles', 'CC BY 4.0', 'https://doi.org/10.1038/s41597-024-03079-5', 'Oskyrko and others 2024'),
    'b': ('AmphiBIO', 'size, eggs and young of amphibians', 'CC BY 4.0', 'https://doi.org/10.1038/sdata.2017.123', 'Oliveira and others 2017'),
    'f': ('FishBase', 'size, depth and way of life of fishes', 'CC BY-NC 4.0', 'https://www.fishbase.se', 'Froese and Pauly, version 25.04'),
    's': ('SeaLifeBase', 'size and depth of other sea life', 'CC BY-NC 4.0', 'https://www.sealifebase.ca', 'Palomares and Pauly, version 25.04'),
    'l': ('LepTraits', 'wingspan and food plants of butterflies', 'CC0', 'https://doi.org/10.1038/s41597-022-01473-5', 'Shirey and others 2022'),
    'k': ('World Checklist of Vascular Plants, version 16', 'growth form, climate and native areas of plants', 'CC BY 3.0', 'https://doi.org/10.34885/egs6-cp24', 'Govaerts, Royal Botanic Gardens, Kew'),
    'g': ('GRIN Taxonomy', 'uses of plants', '', 'https://doi.org/10.48580/d4fm', 'USDA, ARS, National Germplasm Resources Laboratory 2026'),
    'm': ('Bacteria and archaea traits', 'shape, size and way of life of microbes', 'CC BY 4.0', 'https://doi.org/10.1038/s41597-020-0497-4', 'Madin and others 2020'),
    'p': ('The Paleobiology Database', 'authors, measured sizes, food, way of life and surroundings of extinct species', 'CC BY 4.0', 'https://paleobiodb.org', ''),
    'N': ('NOW', 'food, movement and weight of fossil mammals', 'CC BY 4.0', 'https://nowdatabase.org', 'New and Old Worlds Database of Fossil Mammals, The NOW Community 2027'),
    'H': ('HerbiTraits', 'weight and food of large plant eaters that died out', 'CC0', 'https://doi.org/10.1038/s41597-020-00788-5', 'Lundgren and others 2021'),
    'P': ('PHYLACINE 1.2', 'weight of mammals that died out', 'CC0', 'https://doi.org/10.1002/ecy.2443', 'Faurby and others 2018'),
    'X': ('AVOTREX', 'weight and flight of birds that died out', 'CC0', 'https://doi.org/10.1111/geb.13927', 'Sayol and others 2024'),
    'D': ('Benson and others 2014', 'weight of dinosaurs, by the method of Campione and Evans 2012 (BMC Biology)', 'CC0', 'https://doi.org/10.1371/journal.pbio.1001853', 'PLOS Biology'),
    't': ('Catalogue of Life', 'whether a species lives on land, in fresh water or in the sea', 'CC BY 4.0', 'https://www.catalogueoflife.org', ''),
    'w': ('Wikidata', 'links to articles and pictures', 'CC0', 'https://www.wikidata.org', ''),
}


def left_out(points, pairs):
    """(Name, fact) -> how often it came up, for the facts that are left out by hand. A species that got another name since is found by the one of the table. If two
    organisms have the same name, the table has the id of the right one."""
    found = {}
    for name, fact in pairs:
        i, how = points.find(name, [(0, points.count)])
        found[points.name[i] if how == 'before' else name, fact] = 0
    return found


class Facts:
    def __init__(self, points):
        self.points, self.of, self.count, self.missed = points, defaultdict(dict), Counter(), Counter()
        self.out = left_out(points, [(r.get('id') or r['name'], r['fact']) for r in curated('facts_left_out.csv')])

    def add(self, i, key, value, source):
        """The first source for a fact wins, so the order of the steps below matters."""
        value = ' '.join(str(value).split()) if value is not None else ''       # a tab or a new line would break the file
        if not value or key in self.of[i]:
            return
        for called in (self.points.name[i], self.points.id[i]):
            if (called, key) in self.out:
                self.out[called, key] += 1
                return
        self.of[i][key] = (value, source)
        self.count[key + ' ' + source] += 1

    def drop(self, i, key):
        """Takes a fact out again and returns its value, or ''."""
        value, source = self.of[i].pop(key, ('', ''))
        if value:
            self.count[key + ' ' + source] -= 1
        return value

    def rows(self, table, name, inside, what):
        """Matches every row of a table. If several rows lead to one organism, the row with its current name is used, and
        without such a row none: the rows can be about species that are now counted as one."""
        now, before = {}, defaultdict(list)
        for row in table:
            i, how = self.points.find(name(row), inside)
            if how == 'now':
                now.setdefault(i, row)
            elif how == 'before':
                before[i].append(row)
            else:
                self.missed[f'{what}: {how}'] += 1
        for i, rows in before.items():
            if i not in now and len(rows) == 1:
                now[i] = rows[0]
        log(what, len(now), 'of', len(now) + sum(v for k, v in self.missed.items() if k.startswith(what + ':')))
        return now.items()


def number(value, digits=3):
    """A positive number with at most this many meaningful digits, else None."""
    try:
        x = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(x) or x <= 0:
        return None
    x = float(f'{x:.{digits}g}')
    return int(x) if x == int(x) else x


def agree(values, factor):
    """The first value, if no other source is further away than this factor."""
    known = [v for v in values if v]
    return known[0] if known and max(known) <= factor * min(known) else None


def table(*path, **how):
    return pd.read_csv(raw('traits', *path), low_memory=False, **how).to_dict('records')


def sheet(file, name):
    return pd.read_excel(raw('traits', file), sheet_name=name, engine='calamine').to_dict('records')


# ---- animals ----------------------------------------------------------------------------------------------------

ELTON = {'Diet-Inv': 'inv', 'Diet-Vend': 'warm', 'Diet-Vect': 'cold', 'Diet-Vfish': 'fish', 'Diet-Vunk': 'vert', 'Diet-Scav': 'dead',
         'Diet-Fruit': 'fruit', 'Diet-Nect': 'nectar', 'Diet-Seed': 'seed', 'Diet-PlantO': 'plant'}


def elton_food(row):
    share = {code: row[column] for column, code in ELTON.items() if row[column] and row[column] >= 10}
    return ','.join(f'{code}{int(v)}' for code, v in sorted(share.items(), key=lambda x: -x[1]))


# Their size depends on the breed, and tables mix them up with their wild ancestors.
BRED = {'Felis catus', 'Canis familiaris', 'Canis lupus familiaris', 'Equus caballus', 'Equus asinus', 'Bos taurus', 'Bos indicus', 'Bubalus bubalis', 'Ovis aries', 'Capra hircus', 'Sus domesticus',
        'Sus scrofa', 'Cavia porcellus', 'Oryctolagus cuniculus', 'Lama glama', 'Vicugna pacos', 'Mustela putorius', 'Rangifer tarandus', 'Gallus gallus', 'Meleagris gallopavo', 'Cairina moschata', 'Bos grunniens',
        'Bos mutus', 'Bos frontalis', 'Camelus dromedarius', 'Camelus bactrianus', 'Columba livia', 'Anser cygnoides', 'Numida meleagris', 'Serinus canaria', 'Coturnix japonica'}
# The embryo can rest for weeks or months before it grows, so sources count the time in two ways (Renfree and Shaw 2000, Diapause,
# doi:10.1146/annurev.physiol.62.1.353).
RESTS = [('Ursidae', 'family'), ('Mustelidae', 'family'), ('Mephitidae', 'family'), ('Phocidae', 'family'), ('Otariidae', 'family'), ('Odobenidae', 'family'), ('Ailuridae', 'family'), ('Chiroptera', 'order')]
RESTS_TOO = {'Capreolus', 'Dasypus'}
# These birds lay single eggs in the nests of others. Tables give the eggs of a season for them.
IN_OTHER_NESTS = {'Cuculus', 'Cacomantis', 'Chrysococcyx', 'Clamator', 'Hierococcyx', 'Surniculus', 'Eudynamys', 'Scythrops', 'Urodynamis', 'Tapera', 'Dromococcyx', 'Pachycoccyx', 'Microdynamis', 'Cercococcyx',
                  'Indicator', 'Prodotiscus', 'Melichneutes', 'Melignomon', 'Vidua', 'Anomalospiza', 'Molothrus', 'Heteronetta'}


def mammals(facts, t):
    inside = [t.within('Mammalia', 'class')]
    whales = t.within('Cetacea', 'infraorder')              # their lengths in this source are records, not usual lengths
    name = lambda r: r['iucn2020_binomial'] if isinstance(r['iucn2020_binomial'], str) else f"{r['genus']} {r['species']}"
    combine = dict(facts.rows(table('combine_reported.csv'), name, inside, 'COMBINE'))
    elton = dict(facts.rows(table('MamFuncDat.txt', sep='\t', encoding='latin1'), lambda r: r['Scientific'], inside, 'EltonTraits, mammals'))
    amniote = dict(facts.rows((r for r in table('amniote', 'Data_Files', 'Amniote_Database_Aug_2015.csv', na_values=[-999]) if r['class'] == 'Mammalia'),
                              lambda r: f"{r['genus']} {r['species']}", inside, 'Amniotes, mammals'))
    anage = dict(facts.rows((r for r in table('anage', 'anage_data.txt', sep='\t') if r['Class'] == 'Mammalia' and r['Data quality'] in ('high', 'acceptable')),
                            lambda r: f"{r['Genus']} {r['Species']}", inside, 'AnAge, mammals'))
    # Length against weight: a length that does not fit the animal's weight is a mistake or was measured in another way.
    density = [r['adult_mass_g'] / r['adult_body_length_mm'] ** 3 for r in combine.values() if number(r['adult_mass_g']) and number(r['adult_body_length_mm'])]
    usual = statistics.median(density)
    rests = [t.within(*group) for group in RESTS if group[0] in t.groups]
    if len(rests) < len(RESTS):
        log('  not in the tree under this name:', [name for name, _ in RESTS if name not in t.groups])
    eggs = t.within('Monotremata', 'order')
    for i in {*combine, *elton, *amniote, *anage}:
        c, e, a, n = combine.get(i, {}), elton.get(i, {}), amniote.get(i, {}), anage.get(i, {})
        measured = number(e.get('BodyMass-Value')) if e.get('BodyMass-SpecLevel') == 1 else None
        weights = [number(c.get('adult_mass_g')), measured, number(a.get('adult_body_mass_g')), number(n.get('Adult weight (g)'))]
        weight = agree(weights, 1.6) if t.name[i] not in BRED else None
        facts.add(i, 'mass', weight, 'c' if weights[0] else 'e' if weights[1] else 'a' if weights[2] else 'n')
        length = number(c.get('adult_body_length_mm'))
        if length and weight and not whales[0] <= i < whales[1] and 1 / 3.2 < weight / length ** 3 / usual < 3.2:
            facts.add(i, 'body', length, 'c')
        gestation = agree([number(c.get('gestation_length_d')), number(a.get('gestation_d')), number(n.get('Gestation/Incubation (days)'))], 1.15)
        if any(a <= i < b for a, b in [*rests, eggs]) or t.name[i].split(' ')[0] in RESTS_TOO:
            gestation = None
        facts.add(i, 'pregnant', gestation, 'c' if number(c.get('gestation_length_d')) else 'a' if number(a.get('gestation_d')) else 'n')
        litter = agree([number(c.get('litter_size_n'), 2), number(a.get('litter_or_clutch_size_n'), 2), number(n.get('Litter/Clutch size'), 2)], 1.4) if not eggs[0] <= i < eggs[1] else None
        facts.add(i, 'young', litter, 'c' if number(c.get('litter_size_n')) else 'a' if number(a.get('litter_or_clutch_size_n')) else 'n')
        if e.get('Diet-Certainty') == 'ABC':
            facts.add(i, 'food', elton_food(e), 'e')
        if e.get('Activity-Certainty') == 'ABC':
            facts.add(i, 'active', ''.join(letter for letter, column in (('d', 'Activity-Diurnal'), ('n', 'Activity-Nocturnal'), ('t', 'Activity-Crepuscular')) if e[column] == 1), 'e')


def birds(facts, t):
    inside = [t.within('Aves', 'class')]
    avonet = dict(facts.rows(sheet('avonet1.xlsx', 'AVONET2_eBird'), lambda r: r['Species2'], inside, 'AVONET'))
    elton = dict(facts.rows((r for r in table('BirdFuncDat.txt', sep='\t', encoding='latin1') if isinstance(r['Scientific'], str)),
                            lambda r: r['Scientific'], inside, 'EltonTraits, birds'))
    amniote = dict(facts.rows((r for r in table('amniote', 'Data_Files', 'Amniote_Database_Aug_2015.csv', na_values=[-999]) if r['class'] == 'Aves'),
                              lambda r: f"{r['genus']} {r['species']}", inside, 'Amniotes, birds'))
    anage = dict(facts.rows((r for r in table('anage', 'anage_data.txt', sep='\t') if r['Class'] == 'Aves' and r['Data quality'] in ('high', 'acceptable')),
                            lambda r: f"{r['Genus']} {r['Species']}", inside, 'AnAge, birds'))
    for i in {*avonet, *elton, *amniote, *anage}:
        v, e, a, n = avonet.get(i, {}), elton.get(i, {}), amniote.get(i, {}), anage.get(i, {})
        own = v.get('Mass.Source') in ('Dunning', 'Updated_literature', 'Updated_live.sample', 'EltonTraits_Other')
        measured = number(e.get('BodyMass-Value')) if e.get('BodyMass-SpecLevel') == 1 else None
        weights = [number(v.get('Mass')) if own else None, measured, number(a.get('adult_body_mass_g'))]
        facts.add(i, 'mass', agree(weights, 1.6) if t.name[i] not in BRED else None, 'v' if weights[0] else 'e' if weights[1] else 'a')
        sits = agree([number(a.get('incubation_d')), number(n.get('Gestation/Incubation (days)'))], 1.25)
        facts.add(i, 'brood', sits, 'a' if number(a.get('incubation_d')) else 'n')
        eggs = agree([number(a.get('litter_or_clutch_size_n'), 2), number(n.get('Litter/Clutch size'), 2)], 1.4) if t.name[i].split(' ')[0] not in IN_OTHER_NESTS else None
        facts.add(i, 'eggs', eggs, 'a' if number(a.get('litter_or_clutch_size_n')) else 'n')
        if e.get('Diet-Certainty') in ('A', 'B'):
            facts.add(i, 'food', elton_food(e), 'e')
        if e.get('Nocturnal') == 1:
            facts.add(i, 'active', 'n', 'e')
        if isinstance(v.get('Habitat'), str):
            facts.add(i, 'home', v['Habitat'].lower(), 'v')
        # Its column "Migration" is not used: it says that blackbirds and grey herons stay, and that all robins travel far.


def reptiles(facts, t):
    inside = [t.within('Sauropsida', '')]
    a, b = t.within('Aves', 'class')
    inside = [(inside[0][0], a), (b, inside[0][1])]
    L, LF = 'Maximum length ("SVL", mm)/straight carapace length for turtles ("SCL", mm)', 'Maximum female length ("SVL", mm)/straight carapace length for turtles ("SCL", mm)'
    rows = [{k.strip(): v for k, v in r.items()} for r in sheet('repttraits.xlsx', 'Data')]
    found = dict(facts.rows(rows, lambda r: r['Species'], inside, 'ReptTraits'))

    def size(r):
        """Which length says most: the whole animal for snakes and crocodiles, the shell for turtles, the body without the tail for lizards."""
        whole, body = number(r['Maximum total length ("TL", mm)']), max((number(r[L]) or 0, number(r[LF]) or 0))
        if r['Order'] == 'Testudines':
            return 'shell', body or None
        if whole and whole >= body:
            return 'long', whole
        return ('svl', body) if body and r['Suborder'] != 'Serpentes' else ('', None)
    heavy = defaultdict(list)
    for r in found.values():
        kind, length = size(r)
        if length and number(r['Maximum body mass (g)']):
            heavy[r['Suborder'], kind].append(r['Maximum body mass (g)'] / length ** 3)
    usual = {k: statistics.median(v) for k, v in heavy.items() if len(v) >= 5}
    for i, r in found.items():
        kind, length = size(r)
        weight = number(r['Maximum body mass (g)'])
        if length and weight and (r['Suborder'], kind) in usual and 1 / 4 < weight / length ** 3 / usual[r['Suborder'], kind] < 4:
            facts.add(i, 'max' + kind, length, 'r')
        facts.add(i, 'food', {'Carnivorous': 'animals', 'Omnivorous': 'both', 'Herbivorous': 'plants'}.get(r['Diet']), 'r')
        facts.add(i, 'active', {'Diurnal': 'd', 'Nocturnal': 'n', 'Cathemeral': 'dn', 'Crepuscular': 't'}.get(r['Active time']), 'r')
        if r['Venomous (yes or no)'] == 'Yes':
            facts.add(i, 'venom', 'yes', 'r')
        birth = {'oviparous': 'eggs', 'viviparous': 'live', 'ovoviviparous': 'live'}.get(r['Reproductive mode'])
        facts.add(i, 'birth', birth, 'r')
        low, high, mean = (number(r[k], 3) for k in ('Smallest clutch size', 'Largest clutch size', 'Mean number of offspring per litter or number of eggs per clutch'))
        if birth and low and high and low <= high and (not mean or low <= mean <= high):
            facts.add(i, 'eggs' if birth == 'eggs' else 'young', f'{low:g}-{high:g}' if low < high else low, 'r')
        elif birth and mean and not low and not high:
            facts.add(i, 'eggs' if birth == 'eggs' else 'young', number(mean, 2), 'r')


def amphibians(facts, t):
    found = dict(facts.rows(table('amphibio', 'AmphiBIO_v1.csv', encoding='latin1'), lambda r: r['Species'], [(min(i for i, r in t.groups['Amphibia']), t.within('Sauropsida', '')[0])], 'AmphiBIO'))
    for i, r in found.items():
        length = number(r['Body_size_mm'])
        facts.add(i, 'maxsvl' if r['Order'] == 'Anura' else 'maxlong', length, 'b')
        facts.add(i, 'active', ''.join(k for k, c in (('d', 'Diu'), ('n', 'Noc'), ('t', 'Crepu')) if r[c] == 1), 'b')
        ways = [code for code, column in (('live', 'Viv'), ('direct', 'Dir'), ('larva', 'Lar')) if r[column] == 1]
        birth = ways[0] if len(ways) == 1 else None
        facts.add(i, 'birth', birth, 'b')
        low, high = number(r['Litter_size_min_n'], 6), number(r['Litter_size_max_n'], 6)
        if birth and high and (not low or low <= high):
            facts.add(i, 'young' if birth == 'live' else 'eggs', f'{low}-{high}' if low and low < high <= 100 else f'-{high}', 'b')


def long_lives(facts, t):
    """The longest known life. The database gives each record a quality; only the two better ones are used."""
    good = [r for r in table('anage', 'anage_data.txt', sep='\t') if r['Data quality'] in ('high', 'acceptable') and number(r['Maximum longevity (yrs)'], 4)]
    fishes = {f"{r['Genus']} {r['Species']}": number(r['LongevityWild'], 4) for r in pd.read_parquet(raw('traits', 'fb_species.parquet')).to_dict('records')}
    kingdoms = {'Animalia': [t.within('Metazoa', 'kingdom')], 'Plantae': [t.within('Embryophyta', '')]}
    for kingdom, inside in kingdoms.items():
        for i, r in facts.rows((r for r in good if r['Kingdom'] == kingdom), lambda r: f"{r['Genus']} {r['Species']}", inside, f'AnAge, {kingdom}'):
            years = agree([number(r['Maximum longevity (yrs)'], 4), fishes.get(f"{r['Genus']} {r['Species']}")], 1.4)
            if not years:
                continue
            facts.add(i, 'years', f"{years}{ {'wild': 'w', 'captivity': 'c'}.get(r['Specimen origin'], '') if t.name[i] != 'Homo sapiens' else ''}", 'n')


# How FishBase and SeaLifeBase measured a length. Codes that their manual does not explain are left out.
MEASURED = {'TL': 'long', 'SL': 'standard', 'FL': 'fork', 'WD': 'wide', 'ML': 'mantle', 'CL': 'carapace', 'CW': 'carapacewide', 'SHL': 'shell', 'BL': 'bodylong'}
FEEDS = {'hunting macrofauna (predator)': 'hunt', 'grazing on aquatic plants': 'graze', 'selective plankton feeding': 'plankton', 'browsing on substrate': 'browse',
         'filtering plankton': 'filter', 'feeding on a host (parasite)': 'parasite', 'picking parasites off a host (cleaner)': 'clean', 'feeding on dead animals (scavenger)': 'dead'}
ZONE = {'demersal': 'floor', 'benthic': 'floor', 'bathydemersal': 'deepfloor', 'benthopelagic': 'near', 'reef-associated': 'reef', 'bathypelagic': 'deep', 'pelagic': 'open',
        'pelagic-neritic': 'coast', 'pelagic-oceanic': 'ocean', 'epipelagic': 'open', 'sessile': 'fixed'}
MOVES = {'anadromous': 'upriver', 'catadromous': 'downriver', 'amphidromous': 'bothwaters', 'potamodromous': 'river', 'oceanodromous': 'sea'}


def sea(facts, t):
    vertebrates, animals = t.within('Vertebrata', 'subphylum'), t.within('Metazoa', 'kingdom')
    land = t.within('Tetrapoda', 'superclass')
    fishes, others = [(vertebrates[0], land[0]), (land[1], vertebrates[1])], [(animals[0], vertebrates[0]), (vertebrates[1], animals[1])]
    for letter, prefix, inside, what in (('f', 'fb', fishes, 'FishBase'), ('s', 'slb', others, 'SeaLifeBase')):
        read = lambda name: pd.read_parquet(raw('traits', f'{prefix}_{name}.parquet'))
        feeding = {}
        for r in read('ecology')[['SpecCode', 'FeedingType', 'Herbivory2']].to_dict('records'):
            feeding.setdefault(r['SpecCode'], r)
        family = dict(read('families')[['FamCode', 'Family']].itertuples(index=False))
        for i, r in facts.rows(read('species').to_dict('records'), lambda r: f"{r['Genus']} {r['Species']}", inside, what):
            around = {n for n, _ in t.around(i)}
            if letter == 's' and family.get(r['FamCode']) not in around and not t.name[i].startswith(r['Genus'] + ' '):
                facts.missed['SeaLifeBase: another family'] += 1
                continue
            facts.add(i, 'link', int(r['SpecCode']), letter)
            sizes = [(number(r[size], 3), MEASURED.get(str(r[how]).upper())) for size, how in (('Length', 'LTypeMaxM'), ('LengthFemale', 'LTypeMaxF'))]
            sizes = [s for s in sizes if s[0]]
            if sizes and max(sizes, key=lambda s: s[0])[1]:
                length, how = max(sizes, key=lambda s: s[0])
                facts.add(i, 'max' + how, number(length * 10), letter)           # from cm to mm
            weight = number(r['Weight'])
            if letter == 'f':
                facts.add(i, 'maxmass', weight, letter)
            shallow, deep = r['DepthRangeShallow'], r['DepthRangeDeep']
            if deep == deep and deep and deep > 0 and (shallow != shallow or shallow <= deep):
                facts.add(i, 'depth', f'{int(shallow)}-{int(deep)}' if shallow == shallow else int(deep), letter)
            waters = ''.join(code for code, column in (('f', 'Fresh'), ('b', 'Brack'), ('s', 'Saltwater')) if r[column])
            if letter == 'f' or not r.get('Land'):
                facts.add(i, 'water', waters, letter)
            facts.add(i, 'zone', ZONE.get(str(r['DemersPelag']).lower()), letter)
            facts.add(i, 'moves', MOVES.get(r.get('AnaCat')), letter)
            facts.add(i, 'feeds', FEEDS.get(str(feeding.get(r['SpecCode'], {}).get('FeedingType')).lower()), letter)
            facts.add(i, 'danger', {'venomous': 'venom', 'poisonous to eat': 'eat', 'traumatogenic': 'wound'}.get(r['Dangerous']), letter)


def butterflies(facts, t):
    for i, r in facts.rows(table('leptraits', 'LepTraits', 'consensus', 'consensus.csv'), lambda r: r['Species'], [t.within('Lepidoptera', 'order')], 'LepTraits'):
        low, high = number(r['WS_L']), number(r['WS_U'])
        wing = number(r['FW_U'])
        if low and high and low <= high <= 2.5 * low and (not wing or 1.4 * wing <= high <= 3 * wing):
            facts.add(i, 'wings', f'{round(low * 10)}-{round(high * 10)}' if round(low * 10) < round(high * 10) else round(high * 10), 'l')
        plant = r['SoleHostplantFamily'] if isinstance(r['SoleHostplantFamily'], str) else r['PrimaryHostplantFamily']
        if isinstance(plant, str) and re.fullmatch('[A-Z][a-z]+aceae', plant):
            facts.add(i, 'eats', ('only ' if isinstance(r['SoleHostplantFamily'], str) else 'most ') + plant, 'l')


# ---- plants -----------------------------------------------------------------------------------------------------

# Words of the checklist that have a plain meaning. A description with any other word is left out.
FORMS = {'tree', 'shrub', 'subshrub', 'climber', 'liana', 'annual', 'biennial', 'perennial', 'epiphyte', 'lithophyte', 'bamboo', 'helophyte', 'holoparasite', 'holomycotroph', 'geophyte',
         'climbing', 'scrambling', 'succulent', 'semisucculent', 'epiphytic', 'hemiepiphytic', 'lithophytic', 'hemiparasitic', 'holoparasitic', 'holomycotrophic', 'monocarpic', 'herbaceous',
         'tuberous', 'bulbous', 'rhizomatous', 'pseudobulbous', 'or'}
CLIMATES = {'wet tropical', 'temperate', 'subtropical', 'seasonally dry tropical', 'desert or dry shrubland', 'subalpine or subarctic', 'montane tropical'}


# Kew writes many areas in a local language or cut short. The page uses the usual English name.
AREAS = {
    'Krym': 'Crimea', 'Kriti': 'Crete', 'Corse': 'Corsica', 'Sardegna': 'Sardinia', 'Sicilia': 'Sicily', 'Baleares': 'Balearic Islands', 'Føroyar': 'Faroe Islands', 'Jawa': 'Java', 'Sumatera': 'Sumatra',
    'Kirgizstan': 'Kyrgyzstan', 'Tadzhikistan': 'Tajikistan', 'Yakutiya': 'Yakutia', 'Buryatiya': 'Buryatia', 'Burkina': 'Burkina Faso', 'Panamá': 'Panama', 'Québec': 'Quebec', 'NW. Balkan Pen.': 'Northwestern Balkans',
    'Ogasawara-shoto': 'Ogasawara (Bonin) Islands', 'Kazan-retto': 'Volcano Islands', 'Nansei-shoto': 'Nansei (Ryukyu) Islands', 'Türkiye-in-Europe': 'European Türkiye', 'Georgia': 'Georgia (U.S.A.)', 'Washington': 'Washington State',
    'Cape Provinces': 'Cape Provinces of South Africa', 'Northern Provinces': 'Northern Provinces of South Africa', 'Free State': 'Free State of South Africa', 'St.Helena': 'St. Helena', 'Amsterdam-St.Paul Is.': 'Amsterdam and St. Paul Islands',
    'ASIA-TEMPERATE': 'temperate Asia', 'ASIA-TROPICAL': 'tropical Asia',
}


def area(name):
    name = AREAS.get(name) or (name.title() if name.isupper() else name)
    return re.sub(r' I\.$', ' Island', re.sub(r' Is\.$', ' Islands', name))


def plants(facts, t):
    inside = [t.within('Embryophyta', '')]
    with open(raw('wcvp', 'wcvp_names.csv'), encoding='utf8') as f:
        rows = [r for r in csv.DictReader(f, delimiter='|', quoting=csv.QUOTE_NONE) if r['taxon_status'] == 'Accepted' and r['taxon_rank'] == 'Species' and not r['genus_hybrid'] and not r['species_hybrid']]
    found = dict(facts.rows(rows, lambda r: r['taxon_name'], inside, 'WCVP'))
    native, brought, areas = defaultdict(set), Counter(), {}
    wanted = {r['plant_name_id'] for r in found.values()}
    with open(raw('wcvp', 'wcvp_distribution.csv'), encoding='utf8') as f:
        for r in csv.DictReader(f, delimiter='|', quoting=csv.QUOTE_NONE):
            if r['plant_name_id'] in wanted and r['area_code_l3'] and r['location_doubtful'] == '0' and r['extinct'] == '0':
                areas[r['area_code_l3']] = tuple(area(r[level]) for level in ('area', 'region', 'continent'))
                if r['introduced'] == '0':
                    native[r['plant_name_id']].add(r['area_code_l3'])
                else:
                    brought[r['plant_name_id']] += 1
    for i, r in found.items():
        form = r['lifeform_description'].lower().replace(',', ' or')
        if form and set(form.split()) <= FORMS:
            facts.add(i, 'form', r['lifeform_description'].lower(), 'k')
        climate = r['climate_description'].lower()
        facts.add(i, 'climate', climate if climate in CLIMATES else None, 'k')
        year = re.fullmatch(r'\((\d{4})\)', r['first_published'])
        if r['taxon_name'] == t.name[i]:  # else the map shows a former name, or the genus, and those have other authors
            facts.add(i, 'by', ', '.join(x for x in (r['taxon_authors'], year and year[1]) if x) if r['taxon_authors'] else None, 'k')
        facts.add(i, 'native', ' '.join(sorted(native[r['plant_name_id']])), 'k')
        facts.add(i, 'brought', brought[r['plant_name_id']] or None, 'k')
    return {k: areas[k] for k in sorted(areas)}


# GRIN's classes of use, in the order in which the page lists them. Everything else in GRIN is not a use (protection lists, weeds).
USES = ['Human food', 'Food additives', 'Animal food', 'Medicines', 'Materials', 'Fuels', 'Bee plants', 'Social', 'Environmental', 'Vertebrate poisons']


def uses(facts, t):
    with open(raw('grin', 'NameUsage.tsv'), encoding='utf8') as usage, open(raw('grin', 'TaxonProperty.tsv'), encoding='utf8') as properties:
        read = lambda file: csv.DictReader(file, delimiter='\t', quoting=csv.QUOTE_NONE)
        # An accepted name has no status there.
        # Many crops have their uses only at the subspecies or variety that is grown, so those count for the species.
        names = {r['col:ID']: ' '.join(plain(r['col:scientificName']).split(' ')[:2])
                 for r in read(usage) if not r['col:status'] and r['col:rank'] in ('species', 'subspecies', 'variety')}
        use = defaultdict(set)
        for r in read(properties):
            kind = r['col:property'].removeprefix('Economic Use - ')
            if r['col:taxonID'] in names and kind in USES and r['col:value'] != 'delivery system':
                use[names[r['col:taxonID']]].add((USES.index(kind), r['col:value'] or ''))
    for i, k in facts.rows(use, str, [t.within('Embryophyta', '')], 'GRIN uses'):
        # Also beans and spinach are on its list of plants that can poison animals. That says nothing useful about food.
        eaten = any(USES[n] in ('Human food', 'Food additives') for n, _ in use[k])
        facts.add(i, 'use', ';'.join(f'{n}:{what}' for n, what in sorted(use[k]) if USES[n] != 'Vertebrate poisons'), 'g')
        facts.add(i, 'poison', ';'.join(sorted(what for n, what in use[k] if USES[n] == 'Vertebrate poisons')) or '-' if not eaten and any(USES[n] == 'Vertebrate poisons' for n, _ in use[k]) else None, 'g')


# ---- microbes ---------------------------------------------------------------------------------------------------

SHAPES = {'bacillus': 'rod', 'coccus': 'ball', 'filament': 'thread', 'coccobacillus': 'shortrod', 'spiral': 'spiral', 'vibrio': 'comma', 'pleomorphic': 'many'}
AIR = {'aerobic': 'needs', 'obligate aerobic': 'needs', 'anaerobic': 'without', 'obligate anaerobic': 'without', 'facultative': 'both', 'microaerophilic': 'little'}
FOUND = {'soil': 'soil', 'host_animal_endotherm_intestinal': 'gut', 'water_marine': 'sea', 'sediment_marine': 'seafloor', 'host_plant': 'plants', 'host_plant_root-associated': 'roots', 'water_fresh': 'fresh',
         'wastewater': 'waste', 'water_hotspring': 'hotspring', 'water_hypersaline': 'salt', 'host_animal_endotherm': 'warm', 'host_animal_ectotherm': 'cold', 'food_fermented': 'fermented', 'food': 'food',
         'host_animal_endotherm_nasopharyngeal': 'nose', 'host_animal_endotherm_oral': 'mouth', 'sediment_fresh': 'mud'}


def microbes(facts, t):
    inside = [t.within('Bacteria', 'domain'), t.within('Archaea', 'domain')]
    # At least 3 records, and 4 of 5 of them agree. Whether a microbe can swim, and at which temperature it is grown, are often wrong or mixed in this source.
    sure = lambda r, key: r[key] if r[key + '.count'] >= 3 and r[key + '.prop'] >= 80 else None
    for i, r in facts.rows(table('madin_species.csv'), lambda r: r['species'], inside, 'Microbes'):
        facts.add(i, 'shape', SHAPES.get(str(r['cell_shape']).strip()) if r['cell_shape.prop'] >= 80 else None, 'm')
        wide = [number(r[k], 2) for k in ('d1_lo', 'd1_up')]
        long = [number(r[k], 2) for k in ('d2_lo', 'd2_up')]
        span = lambda two: '-'.join(f'{x:g}' for x in sorted({x for x in two if x}))
        if (all(wide) or all(long)) and any(wide) and max(filter(None, wide)) < 20 and (not any(long) or max(filter(None, long)) < 200):
            facts.add(i, 'cell', span(wide) + ('x' + span(long) if any(long) else ''), 'm')
        facts.add(i, 'air', AIR.get(sure(r, 'metabolism')), 'm')
        warm = r['optimum_tmp']
        facts.add(i, 'warmth', round(warm) if 45 <= warm < 125 or -5 < warm <= 15 else None, 'm')
        facts.add(i, 'found', FOUND.get(sure(r, 'isolation_source')), 'm')


# ---- extinct species, and where a species lives -------------------------------------------------------------------

FOSSIL_FOOD = {'carnivore', 'herbivore', 'omnivore', 'insectivore', 'piscivore', 'grazer', 'browser', 'frugivore', 'granivore', 'folivore', 'suspension feeder', 'deposit feeder', 'detritivore',
               'durophage', 'microcarnivore', 'parasite', 'photoautotroph', 'photosymbiotic', 'chemosymbiotic', 'coprophage', 'nectarivore'}
CLOSE = {'species', 'subspecies', 'genus', 'subgenus', 'tribe', 'subtribe', 'subfamily', 'family', 'superfamily', 'infraorder', 'suborder', 'order', 'unranked clade'}
# These are larger, but all of their known members feed in the same way: on animals, and on what floats in the water.
EAT_ALIKE = {'Chondrichthyes', 'Disparida'}


def group_rules(t):
    """What a source says of a whole group does not always fit its members. Gives what to use instead: the value itself, another
    one from the list, or nothing."""
    def parts(names):
        found = []
        for name in filter(None, names.split(';')):
            (_, rank), = t.groups[name]                         # fails if several groups have this name
            found.append(t.within(name, rank))
        return found
    rules = defaultdict(list)
    for r in curated('group_facts_left_out.csv'):
        for group in r['groups'].split(';'):
            rules[r['fact'], group].append((parts(r['members']), parts(r['but_not']), r['instead']))

    def fits(key, group, i, value):
        for members, others, instead in rules[key, group] + rules[key, '']:
            if (not members or any(a <= i < b for a, b in members)) and not any(a <= i < b for a, b in others):
                return instead
        return value
    return fits


# Rock that speaks against a home in the sea, or in fresh water. Caves, dunes and tar also hold visitors, and a coast holds both.
ASHORE, AT_SEA = {'land', 'river', 'freshwater', 'lake', 'swamp', 'spring'}, {'sea', 'reef', 'shallow', 'shelf', 'deep'}


def author(by, rank, first, now):
    """Brackets mean that a species was first placed in another genus. The Paleobiology Database also puts them around the
    authors of groups, and of species that are back in their first genus, such as Brachiosaurus altithorax. Those go."""
    moved = rank in ('species', 'subspecies') and first.split(' ')[0] != now.split(' ')[0]
    return by if moved else re.sub(r'^\((.*)\)$', r'\1', by)


def fossils(facts, t):
    """The Paleobiology Database gives food and surroundings for whole groups, and every member inherits them. The value is
    kept together with the group it was given for. It is dropped if that group is larger than an order, if it does not fit the
    members (curated/group_facts_left_out.csv), or if the rock around the fossils says otherwise."""
    with open(raw('pbdb_ecospace.csv'), encoding='utf8') as f:
        rows = [r for r in csv.DictReader(f) if r['orig_no'] == r['accepted_no'] == r['taxon_no']]
    rank = extinct.ranks(rows)
    close = lambda group: group in EAT_ALIKE or group in rank and rank[group] <= CLOSE
    own = {r['accepted_no']: r for r in rows}
    fits, homes = group_rules(t), defaultdict(list)
    mammals, backbone = t.within('Mammalia', 'class'), t.within('Vertebrata', 'subphylum')
    for i in range(t.count):
        taxon = extinct.number(t, i)
        r = own.get(str(taxon))
        if not r:
            continue
        if not t.id[i].startswith('p'):
            facts.add(i, 'pbdb', taxon, 'p')                    # with it the page asks for the places of the finds
        facts.add(i, 'by', author(r['taxon_attr'].strip(), t.rank[i], r['taxon_name'], t.name[i]), 'p')
        if not t.tip[i]:
            continue
        known = facts.of.get(i, {}).keys()                      # what another source says of the species itself
        food = [w.strip().strip('"') for w in r['diet'].split(',') if w.strip()]
        if food and not known & {'food', 'feeds'} and set(food) <= FOSSIL_FOOD and close(r['diet_basis']):
            # A snail grazes algae, a horse grass. A sponge filters the water for tiny bits, a whale for animals.
            food = ['grass' if w == 'grazer' and mammals[0] <= i < mammals[1] else 'sieve' if w == 'suspension feeder' and backbone[0] <= i < backbone[1] else w for w in food]
            said = fits('ate', r['diet_basis'], i, ','.join(dict.fromkeys(food)))
            facts.add(i, 'ate', said and said + ('' if r['diet_basis'] == t.name[i] else '/' + r['diet_basis']), 'p')
        where = {w for w in r['taxon_environment'].split(',') if w}
        broad = ''.join(code for code, words in (('l', {'terrestrial'}), ('f', {'freshwater'}), ('b', {'brackish'}), ('s', {'marine', 'coastal', 'inner shelf', 'outer shelf', 'oceanic'})) if where & words)
        if broad and not known & {'home', 'water', 'zone'} and close(r['environment_basis']):
            homes[broad, r['environment_basis']].append(i)
    for (broad, group), members in homes.items():
        rock = {i: set(facts.of[i]['buried'][0].removeprefix('most:').split(',')) for i in members if 'buried' in facts.of[i]}
        against = {i for i, places in rock.items() if places <= (AT_SEA if broad == 'f' else ASHORE if broad in ('s', 'bs') else set())}
        if len(against) >= 3 and len(against) >= .1 * len(rock):
            continue                                            # wrong for many members, so doubtful for the others
        for i in members:
            if i not in against and fits('lived', group, i, broad):
                facts.add(i, 'lived', broad + ('' if group == t.name[i] else '/' + group), 'p')


def surroundings(facts, t):
    """Land, fresh water or sea, from the Catalogue of Life. The name must be accepted there once, in the same kingdom."""
    parts = {'Animalia': [t.within('Metazoa', 'kingdom')], 'Plantae': [t.within('Archaeplastida', 'kingdom')], 'Fungi': [t.within('Fungi', 'kingdom')]}
    found, others = defaultdict(list), {t.name[i]: i for i in extinct.from_another_list(t)}
    with zipfile.ZipFile(raw('col.zip')) as z, io.TextIOWrapper(z.open('NameUsage.tsv'), 'utf8') as f:
        for r in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE):
            if r['col:scientificName'] in others and r['col:authorship']:
                facts.drop(others[r['col:scientificName']], 'by')   # the page asks GBIF, which has the author from the Catalogue
            if r['col:environment'] and r['col:status'] == 'accepted' and r['col:rank'] == 'species' and r['col:kingdom'] in parts:
                i, how = t.find(re.sub(r' \(.*?\)', '', r['col:scientificName']), parts[r['col:kingdom']])
                if how == 'now':
                    found[i].append(r['col:environment'])
    for i, values in found.items():
        if len(values) == 1 and t.tip[i]:
            words = values[0].split(',')
            where = ''.join(k for k, w in (('l', 'terrestrial'), ('f', 'freshwater'), ('b', 'brackish'), ('s', 'marine')) if w in words)
            # For extinct ones, this is about the species itself and replaces what is said of its whole group. If the two contradict each other, both go.
            group = facts.drop(i, 'lived').split('/')[0]
            if not group or set(group) & set(where):
                facts.add(i, 'env', where, 't')
    log('Catalogue of Life, surroundings', len(found))


# ---- pictures, articles, and the files -----------------------------------------------------------------------------

def by_hand(t):
    """Position -> the article that was chosen by hand, and the item whose picture is used."""
    ids, found = {id: i for i, id in enumerate(t.id) if id}, {}
    for r in curated('articles.csv'):
        i = ids[r['id']] if r['id'] else next(i for i in range(t.count) if not t.name[i] and r['name'] in [n for n, _ in t.nearly[i]])
        if r['name'] not in t.names(i):
            raise SystemExit(f"articles.csv: {r['id']} is not {r['name']}")
        found[i] = r['article'], int(r['item'][1:]) if r['item'] else None
    return found


def links(facts, t):
    """Wikidata's picture and article of each point, and a check of the articles that the tree files name. If one of them is
    about a larger group or about a part of the species, its scientific name is kept with it, so that the page can say so. What the entry of the name of today
    does not have comes from the one of a former name, or from the one that the article belongs to: the Neanderthals are Homo sapiens neanderthalensis here, and
    their article and picture are at Homo neanderthalensis."""
    items, own, more, wider, _, keeper = wikidata.match(t)
    hand, shots = by_hand(t), pictures.Pictures(items, t)
    owner, owned, changed = {title: item for item, title in items.titles.items()}, set(own.values()), []

    def another(i, j):
        """The name of an entry, if it is about a larger group or about a part of the organism."""
        name = items.names.get(j, ('',))[0]
        return name if wikidata.of_another((t.name[i], *t.older[i]), name) else None

    def called(i):
        """The names of this organism alone, the one of today first. A branch without a name goes by the group that it nearly is."""
        return [t.name[i], *t.older[i]] if t.name[i] else t.names(i)

    def picture(i, entries, around, better=None):
        """The entry and the file of the picture. better: an entry chosen by hand. around: the entry of a larger group that has only this one point."""
        names, file = called(i), pictures.first(items.pictures[better]) if better in items.pictures else None
        if file and not shots.picked(i, names) and shots.told(file, i, names) != 'no':
            return better, file
        return shots.best(entries, i, names, around) or (None, None)

    def shown(i, j, file):
        """The same for the picture of an entry. It can show the organism itself, although the entry is about its genus. And nobody can know which species of its genus
        it shows, although the entry is about one: the drawing of Proconsul is at two species."""
        names = called(i)
        if file and shots.told(file, i, names) == 'genus':
            return names[0].split()[0]
        if j is None or shots.sure(file, i, names) == 2:
            return None
        name = items.names.get(j, ('',))[0]
        return another(i, j) or (name if j == wider.get(i) and wikidata.NAME.match(name) else None)
    for i in range(t.count):
        page, item, others, around = t.page[i], own.get(i), more.get(i, ()), wider.get(i)
        if i in hand:
            title, better = hand[i]
            facts.add(i, 'page', title, 'w')
            if title == '-' and not better:
                continue
            entry, file = picture(i, (item, *others), around, better)
            facts.add(i, 'picture', file, 'w')
            facts.add(i, 'inat', next((items.inat[j][0] for j in (item, *others, better) if len(items.inat.get(j, ())) == 1), None), 'w')
            facts.add(i, 'simple', items.simple.get(owner.get(title)), 'w')
            facts.add(i, 'pagefor', another(i, owner.get(title)), 'w')
            facts.add(i, 'picturefor', shown(i, entry, file), 'w')        # the picture of Cyclopteris lobata is a leaf of Cyclopteris rhomboidea
            continue
        about = owner.get(page.replace('_', ' ')) if page else None
        if about and about != around and wikidata.taken(t, items, i, about, keeper):
            page, about = '', None
        if about and about not in (item, around):
            # The article is about an organism that Wikidata writes in another way (Citrus × sinensis), or about its tame form
            # (the horse, for the wild horse). Then it stays. Or it is about something else.
            names, other = set(t.names(i)), items.around(about)
            near = wikidata.shared(t, i, other)
            if wikidata.conflict(t, i, other | set(items.names.get(about, ()))):
                page = ''
            elif item is None and near and near not in wikidata.WIDE:
                item = about
            elif item in items.titles and not names & other:
                page = items.titles[item]
            elif near is not None and about not in owned:
                # The entry with the article has the picture as well: Padina pavonica has an empty entry, and a second one with a mistake in the name. Lists
                # do not agree about the first animals, so the smallest group that they share with our tree can be as large as all animals.
                others = (*others, about)
        if not page:
            page = next((items.titles[j] for j in (item, *others, around) if j in items.titles), '')
        if page != t.page[i]:
            facts.add(i, 'page', page or '-', 'w')
            if t.page[i]:
                changed.append((t.name[i], t.page[i], page or '-'))
        about = owner.get(page.replace('_', ' '))
        entry, file = picture(i, (item, *others), around)
        facts.add(i, 'pagefor', another(i, about), 'w')
        facts.add(i, 'picturefor', shown(i, entry, file), 'w')
        facts.add(i, 'picture', file, 'w')
        if file and 'picture' not in facts.of.get(i, ()):                # left out by hand
            facts.drop(i, 'picturefor')
        facts.add(i, 'inat', next((items.inat[j][0] for j in (item, *others) if len(items.inat.get(j, ())) == 1), None), 'w')
        facts.add(i, 'simple', items.simple.get(about) if page else None, 'w')
    log(f'articles: {facts.count["page w"]} added or changed, {len(changed)} of them named another article before')
    return changed


MAIN = ['domain', 'kingdom', 'phylum', 'class', 'order', 'family', 'genus']
MOST = 400              # best-known groups of one rank that a list names. Some orders have thousands of genera that no family is known for


def inside(facts, t):
    """For browsing: which groups of a main rank lie directly inside another one, without a third one between them. An entry is
    "number|rank|members|extinct members|fame|name|everyday name". If a list is cut, "cut" says how many there are of that rank.
    Returns those that lie in no other one."""
    first, lists, fame = {}, defaultdict(list), list(t.fame)
    for i in range(t.count - 1, 0, -1):                    # a group is as well known as its best-known member
        if t.up[i] >= 0:
            fame[t.up[i]] = max(fame[t.up[i]], fame[i])
    for i in range(1, t.count):
        ranks = [(MAIN.index(rank), name) for name, rank in t.titles(i) if rank in MAIN]
        if not ranks:
            continue
        rank, name = first[i] = min(ranks)
        q = t.up[i]
        while q > 0 and q not in first:
            q = t.up[q]
        common = t.common[i] if name == t.name[i] or not t.name[i] else ''
        lists[max(q, 0)].append((-fame[i], -t.tips[i], rank, '|'.join(map(str, (t.number[i], rank, t.tips[i], t.gone[i], fame[i], name, common)))))
    top = ''
    for i, entries in lists.items():
        entries.sort()
        count, kept = Counter(), []
        for _, _, rank, entry in entries:
            count[rank] += 1
            if count[rank] <= MOST:
                kept.append(entry)
        if i:
            facts.add(i, 'in', ';'.join(kept), 'o')
            facts.add(i, 'cut', ';'.join(f'{rank}:{n}' for rank, n in sorted(count.items()) if n > MOST), 'o')
        else:
            top = ';'.join(kept)
    return top


def write(facts, t, areas, top):
    folder = os.path.join(OUT, 'facts')
    os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):
        os.remove(os.path.join(folder, old))
    with open(os.path.join(OUT, 'meta.json'), encoding='utf8') as f:
        meta = json.load(f)
    files = defaultdict(list)
    for i, own in facts.of.items():
        if own:
            files[t.file[i]].append((t.row[i], own))
    size = 0
    for n in range(meta['files']['tree']):
        lines = ('\t'.join([str(row), *(f'{key}{source}{value}' for key, (value, source) in ((k + '=', v) for k, v in own.items()))]) for row, own in sorted(files[n]))
        data = gzip.compress('\n'.join(lines).encode(), 9, mtime=0)
        size += len(data)
        with open(os.path.join(folder, f'{n}.bin'), 'wb') as f:
            f.write(data)
    used = {source for own in facts.of.values() for _, source in own.values()}
    about = {'version': meta['version'], 'sources': {k: dict(zip(('name', 'use', 'license', 'url', 'by'), v)) for k, v in SOURCES.items() if k in used}, 'areas': areas, 'uses': USES, 'ranks': MAIN, 'top': top}
    with open(os.path.join(OUT, 'facts.json'), 'w', encoding='utf8') as f:
        json.dump(about, f, ensure_ascii=False, separators=(',', ':'))
    log(f'{sum(map(len, files.values()))} organisms and groups with facts, {size / 1e6:.1f} MB')


def main():
    t = Points()
    facts = Facts(t)
    for step in (mammals, birds, reptiles, amphibians, long_lives, sea, butterflies):
        step(facts, t)
    areas = plants(facts, t)
    for step in (uses, microbes, extinct.rock, fossils, extinct.types, extinct.sizes, extinct.way, studies.studies, surroundings):
        step(facts, t)
    wrong = links(facts, t)
    write(facts, t, areas, inside(facts, t))
    for name, n in sorted(facts.count.items()):
        log(f'{n:8d} {name}')
    log(dict(facts.missed))
    log('left out by hand, but not in any source:', [k for k, n in facts.out.items() if not n])
    return facts, wrong


if __name__ == '__main__':
    main()
