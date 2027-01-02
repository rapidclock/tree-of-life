"""Facts about extinct organisms that researchers worked out from fossils: food, movement and weight. Used by facts.py.

Nobody has weighed a mammoth. So these facts have keys of their own, and the page says that a value was worked out, and from what.
"""
import json
import re
import statistics
from collections import Counter, defaultdict

import pandas as pd

from common import log, raw


def gone(t, name, inside):
    """Position of an extinct organism with this name inside these parts of the tree."""
    i, _ = t.find(str(name).replace('_', ' ').strip(), inside)
    return i if i is not None and t.tip[i] and t.gone[i] else None


# ---- fossil mammals ------------------------------------------------------------------------------------------------

# The codes of the NOW database, in the order of the explanations on its website, -> ours. They are put into words in
# site/js/fossil-facts.js. Two of its codes, fol/fr and meat_insec, are not explained there. Then only the broader one is used.
FOOD = {
    'browse': 'leaves', 'graze': 'grass', 'fr_grass': 'freshgrass', 'br/gr': 'leavesgrass', 'br_gr': 'leavesgrass', 'fruit': 'fruit', 'h_fruit': 'fruit', 'fr-se-res': 'fruitseeds', 'gran': 'seeds', 'seeds': 'seeds',
    'roots': 'roots', 'cortex': 'bark', 'plant_dom': 'mostlyplants', 'anim_dom': 'mostlyanimals', 'insect_dom': 'mostlyinsects', 'm/bone': 'meatbone', 'meat': 'mostlymeat', 'meat_only': 'onlymeat', 'hard': 'shells',
    'soft': 'soft', 'mixed': 'small', 'myrmec': 'ants',
}
BROAD = {'herbivore': 'plants', 'carnivore': 'animals', 'omnivore': 'both', 'invert': 'small', 'piscivore': 'fish'}
# The finer words that fit a broader one. Records that contradict themselves are not used.
FITS = {
    'herbivore': {'leaves', 'grass', 'freshgrass', 'leavesgrass', 'fruit', 'fruitseeds', 'seeds', 'roots', 'bark'}, 'omnivore': {'mostlyplants', 'mostlyanimals', 'mostlyinsects', 'fruit', 'fruitseeds'},
    'carnivore': {'meatbone', 'mostlymeat', 'onlymeat'}, 'invert': {'shells', 'soft', 'small', 'ants', 'mostlyinsects'}, 'piscivore': set(),
}
# What the Paleobiology Database can say of the same animal or its group without contradicting a finer word.
PLANTS, FLESH = {'herbivore', 'grass', 'browser', 'folivore', 'frugivore', 'granivore'}, {'carnivore', 'insectivore'}
AGREES = {
    'grass': {'herbivore', 'grass'}, 'freshgrass': {'herbivore', 'grass'}, 'leaves': {'herbivore', 'browser', 'folivore'}, 'leavesgrass': {'herbivore', 'grass', 'browser', 'folivore'}, 'fruit': {'herbivore', 'frugivore'},
    'fruitseeds': {'herbivore', 'frugivore', 'granivore'}, 'seeds': {'herbivore', 'granivore'}, 'roots': {'herbivore'}, 'bark': {'herbivore', 'browser'}, 'mostlyplants': PLANTS, 'mostlyanimals': FLESH, 'mostlyinsects': FLESH,
    'small': FLESH, 'soft': FLESH, 'ants': FLESH, 'shells': FLESH | {'durophage'}, 'meatbone': {'carnivore'}, 'mostlymeat': {'carnivore'}, 'onlymeat': {'carnivore'},
}
MOVES = {'pow_flight': 'fly', 'npow_flight': 'glide', 'swimming': 'swim', 'arboreal': 'trees', 'scansorial': 'climb', 'semi-fossorial': 'dig', 'fossorial': 'under', 'surficial': 'ground'}
# How early humans lived is debated. Hand-checked facts tell about the well-known ones.
HUMANS = {'Homo', 'Australopithecus', 'Paranthropus', 'Ardipithecus', 'Sahelanthropus', 'Orrorin', 'Kenyanthropus'}
GAIT = {'cursorial': 'run', 'hyper_curs': 'run', 'graviportal': 'heavy', 'saltatory': 'jump', 'k_walk': 'knuckles', 'arb_suspensory': 'hang', 'bipedal_str': 'twolegs'}


def now(facts, t, weights):
    """Food, movement and weight of fossil mammals, as experts judged them by teeth and bones, from the NOW database. Its classes
    of body length are not used, because they do not fit some of the weights."""
    inside, seen, odd, unlike = [t.within('Mammalia', 'class')], defaultdict(list), 0, 0
    for r in json.load(open(raw('traits', 'now_species.json'), encoding='utf8')):
        # Left out: names that are no longer used, and finds that are not named to the species.
        if not r['taxonomic_status'] and r['unique_identifier'] == '-' and re.match('[a-z]', r['species_name'] or '') and r['genus_name'] not in HUMANS:
            name = f"{r['genus_name']} {r['species_name']}"
            i = gone(t, name, inside)
            if i is not None:
                seen[i].append((name != t.name[i], r))
    for i, records in seen.items():
        r = min(records, key=lambda x: x[0])[1]
        broad, fine = r['diet2'], FOOD.get(r['diet3'])
        other = set(facts.of.get(i, {}).get('ate', ('',))[0].split('/')[0].split(',')) - {''}
        if fine and other and not other & (AGREES[fine] | {'omnivore'}):
            fine, unlike = None, unlike + 1                     # grass or leaves? Then the page only says "plants"
            if broad not in BROAD:
                facts.drop(i, 'ate')
        if fine and broad in FITS and fine not in FITS[broad]:
            odd += 1
        else:
            facts.add(i, 'eaten', fine or BROAD.get(broad), 'N')
        where, moves, gait = r['locomo1'], MOVES.get(r['locomo2']), GAIT.get(r['locomo3'])
        if moves in ('fly', 'glide') and where not in ('ae', None, '') or moves == 'swim' and where not in ('aq', 'sa', None, ''):
            odd += 1
        elif where == 'sa':
            facts.add(i, 'moved', 'water', 'N')
        elif where == 'aq':
            facts.add(i, 'moved', 'swim', 'N')
        elif gait == 'hang' and moves == 'trees' or gait in ('run', 'heavy', 'jump', 'knuckles', 'twolegs') and moves in ('ground', None):
            facts.add(i, 'moved', gait, 'N')
        else:
            facts.add(i, 'moved', moves, 'N')
        if r['body_mass']:
            weights[i].append(('N', float(r['body_mass']), float(r['body_mass']), 'bones'))
    # A weight far from those of all others in the same genus can be a typing mistake.
    genera = defaultdict(list)
    for i in seen:
        genera[t.name[i].split()[0]] += [v[1] for v in weights.get(i, ()) if v[0] == 'N']
    for i in seen:
        others = list(genera[t.name[i].split()[0]])
        for v in [v for v in weights.get(i, ()) if v[0] == 'N' and len(others) > 2]:
            others.remove(v[1])
            if all(max(v[1], o) > 3 * min(v[1], o) for o in others) and not 1 / 8 < v[1] / statistics.median(others) < 8:
                weights[i].remove(v)
                log(f'  weight of {t.name[i]} left out: {v[1]:,.0f} g, others of its genus {min(others):,.0f} to {max(others):,.0f} g')
    log(f'  NOW: {len(seen):,} extinct mammals, {odd} statements left out because they contradict themselves, {unlike} foods made broader because they contradict the Paleobiology Database')


# ---- large plant eaters of the ice ages ----------------------------------------------------------------------------

# How a weight was worked out. Smaller words come after the ones that contain them.
FROM = [('femur', 'legs'), ('humerus', 'legs'), ('radius', 'legs'), ('metacarp', 'legs'), ('tarso', 'legs'), ('talus', 'legs'), ('shoulder', 'height'), ('m1', 'teeth'), ('teeth', 'teeth'), ('mandib', 'skull'), ('skull', 'skull'),
        ('volumetric', 'model'), ('measured', 'weighed')]
# How researchers know what an animal ate. Evidence from another species does not count.
EVIDENCE = [('stomach', 'stomach'), ('bolus', 'bolus'), ('coprolites', 'dung'), ('wear', 'wear'), ('isotopes', 'isotopes'), ('craniodental', 'shape')]


def plant_eaters(facts, t, weights):
    """Weight and food of large plant eaters that died out in the last 130,000 years, from HerbiTraits."""
    inside = [t.within('Mammalia', 'class'), t.within('Aves', 'class')]
    for r in pd.read_excel(raw('traits', 'herbitraits.xlsx'), sheet_name='Data', engine='calamine').to_dict('records'):
        i = gone(t, r['Binomial'], inside)
        if i is None or r['Domesticated']:
            continue
        if r['Mass.Method.Reliability'] >= 1 and 'Expert' not in r['Mass.Method'] and 'island' not in r['Mass.Method']:
            weights[i].append(('H', r['Mass.g'], r['Mass.g'], next((code for word, code in FROM if word in r['Mass.Method'].lower()), 'bones')))
        evidence = [e for e in str(r['Diet.Method']).split(';') if not re.search(r'\((Genus|Family)\)|Inferred|Expert|Imputed', e)]
        known = [code for word, code in EVIDENCE if any(word in e for e in evidence)]
        food = {'Browser': 'mostlyleaves', 'Mixed Feeder': 'leavesgrass', 'Grazer': 'grass', 'Omnivore': 'both'}[r['Guild.w.Omnivory']]
        if r['Diet.Method.Reliability'] >= 2 and known and food != 'both':
            facts.add(i, 'eaten', f"{food}:{','.join(known)}", 'H')


def mammals_lately(t, weights):
    """Weights of mammals that died out in the last 130,000 years, from PHYLACINE. Values that it filled in itself are not used."""
    found = pd.read_csv(raw('traits', 'phylacine.csv'))
    for r in found[found['Mass.Method'] == 'Reported'].to_dict('records'):
        i = gone(t, r['Binomial.1.2'], [t.within('Mammalia', 'class')])
        # HerbiTraits took many of its weights from here, and says more about them.
        if i is not None and not any(source == 'H' for source, *_ in weights[i]):
            weights[i].append(('P', r['Mass.g'], r['Mass.g'], 'study'))


def birds_lately(facts, t, weights):
    """Birds that died out since people spread over the world, from AVOTREX. Values that it filled in itself are not used."""
    for r in pd.read_csv(raw('traits', 'avotrex.csv')).to_dict('records'):
        i = gone(t, r['species'], [t.within('Aves', 'class')])
        if i is None:
            continue
        if r['body_imputation_type'] == 'Literature':
            weights[i].append(('X', r['body_mass'], r['body_mass'], 'study'))
        if r['flight_imputation_type'] == 'Literature':
            facts.add(i, 'flew', {0: 'no', .5: 'weakly'}.get(r['flight_ability']), 'X')


# ---- dinosaurs -----------------------------------------------------------------------------------------------------

def dinosaurs(t, weights):
    """Weights of grown dinosaurs, worked out from the thickness of their thigh bones, and of the upper arm bones of those that
    walked on four legs. Benson and others 2014. Only bones whose thickness was measured and not itself estimated are used."""
    weighed, grown = (pd.read_excel(raw('traits', 'dinosaurs.xls'), sheet_name=sheet, engine='calamine') for sheet in ('Mass estimates', 'Full data'))
    upright, fours = (next(c for c in weighed.columns if c.startswith(f'Mass {n}')) for n in (1, 2))
    if list(weighed.Taxon) != list(grown.Taxon):
        raise ValueError('the two tables of dinosaurs no longer fit together')
    animals = defaultdict(list)
    for name, a, b, how, young in zip(weighed.Taxon, weighed[upright], weighed[fours], weighed.Notes, grown.Juvenile):
        i = gone(t, name, [t.within('Reptilia', 'class')])
        if i is not None and not young and a == a and b == b and how == 'measured circumferences':
            animals[i].append((a * 1000, b * 1000))
    for i, values in animals.items():
        # Some could walk on two legs or on four. Then the study gives a weight for each.
        if all(max(a, b) <= 1.6 * min(a, b) for a, b in values):
            weights[i].append(('D', min(min(v) for v in values), max(max(v) for v in values), f'legs{len(values)}'))


# ---- one weight from several sources -------------------------------------------------------------------------------

def weigh(facts, t, weights):
    """The best weight of each organism in grams. Sources that differ by more than about a half are shown as a range. Where they
    differ more than three times, none is shown. The databases of living animals have some that died out lately, such as
    Steller's sea cow. Their weights are compared too, and stay if no other source differs as much."""
    count = Counter()
    for i, values in weights.items():
        if not values:
            continue
        mass, source = facts.of.get(i, {}).get('mass', (None, None))
        if mass:
            values.append((source, float(mass), float(mass), 'study'))
        values.sort(key=lambda v: 'HDXNPcevan'.index(v[0]))     # from the best explained to the least
        low, high = min(values, key=lambda v: v[1]), max(values, key=lambda v: v[2])
        best, differ = values[0], low[0] != high[0] and high[2] > 1.6 * low[1]
        if mass and not differ:
            count['known'] += 1
            continue
        if mass:
            facts.drop(i, 'mass')
        if high[2] > 3 * low[1] and len(values) > 1:
            count['too different'] += 1
        elif differ:
            facts.add(i, 'weighs', f'{low[1]:.3g}/{low[3]}', low[0])
            facts.add(i, 'weighs2', f'{high[2]:.3g}/{high[3]}', high[0])
            count['range'] += 1
        else:
            facts.add(i, 'weighs', f'{best[1]:.3g}' + (f'-{best[2]:.3g}' if best[2] > best[1] else '') + f'/{best[3]}', best[0])
            count['one'] += 1
    log('  estimated weights:', dict(count))


def studies(facts, t):
    weights = defaultdict(list)
    plant_eaters(facts, t, weights)
    now(facts, t, weights)
    mammals_lately(t, weights)
    birds_lately(facts, t, weights)
    dinosaurs(t, weights)
    weigh(facts, t, weights)
