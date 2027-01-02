"""Step 6. Choose the dates to show, so that no split is older than the split it came from.

Dates come from hundreds of studies that did not know about each other, so they contradict each other here and there.
Out of all dates this keeps the set with the most support in which nothing contradicts. Support is the number of
independent studies. Fossils count too: a split must be older than the fossils found on its branches.

Order of trust: dates checked by hand, then dates from published studies, then the calculated dates of Duke et al. 2026.
For a split with several studies, the map draws the middle of them. If that contradicts other dates, it draws the nearest moment that fits, but only if that is still
within the range of the studies. If not, the split has no moment on the map, and the card still tells what the studies say.
A calculated date is used only where no published date is, and only if it fits between the published ones.
"""
import bisect
import collections
import math

import match
from common import curated, load, log, save
from graft import is_uncertain

HAND, PUBLISHED, CALCULATED = 1, 2, 3        # who vouches for a date


def best_set(parent, value, weight, limits):
    """Pick points so that ages never increase going up to the living, with the largest total weight.

    value, weight: dicts point -> age, support. limits: point -> list of (fossil age, support): the point should be at
    least that old. Returns the set of chosen points.

    For each point we keep how much support its branch can reach under an age limit, as a list of steps (age, gain).
    Choosing the point itself adds its support at its own age and uses up that much gain above it. "until" is the age
    limit from which leaving the point out is just as good.
    """
    n = len(parent)
    steps = {}
    until = {}

    def add(a, key, w):
        i = bisect.bisect_right(a[0], key)
        a[0].insert(i, key)
        a[1].insert(i, w)
        return i

    for v in range(n - 1, -1, -1):
        a = steps.pop(v, None)
        if v in limits:
            a = a or ([], [])
            for key, w in limits[v]:
                add(a, key, w)
        if v in value:
            a = a or ([], [])
            left = weight[v]
            i = add(a, value[v], left) + 1
            j = last = i
            while j < len(a[0]) and left > 1e-9:
                last = j
                use = min(left, a[1][j])
                a[1][j] -= use
                left -= use
                if a[1][j] <= 1e-9:
                    j += 1
            until[v] = math.inf if left > 1e-9 else a[0][last]
            del a[0][i:j], a[1][i:j]
        if a and v:
            b = steps.get(parent[v])
            if b is None:
                steps[parent[v]] = a
            else:
                if len(b[0]) < len(a[0]):
                    a, b = b, a
                for key, w in zip(*a):
                    add(b, key, w)
                steps[parent[v]] = b
    chosen = set()
    cap = [math.inf] * n
    for v in range(n):
        c = cap[parent[v]] if v else math.inf
        if v in value and value[v] <= c and (c < until[v] or until[v] == math.inf):
            chosen.add(v)
            c = value[v]
        cap[v] = c
    return chosen


def move(parent, value, chosen, limits, ranges):
    """Finds room for dates that were not chosen: the nearest age that fits, if it is not younger or older than what the studies of the split say.

    ranges: point -> (number of studies, youngest, oldest), for splits with two or more studies. Those with the most studies go first.
    Changes value and chosen. Returns how many were moved."""
    n = len(parent)
    cap, least = [math.inf] * n, [0.] * n           # age of the closest chosen split at or above a point, and what the point has to be at least
    for v in range(n):
        cap[v] = value[v] if v in chosen else cap[parent[v]] if v else math.inf
    for v in range(n - 1, -1, -1):
        least[v] = max([least[v]] + [a for a, _ in limits.get(v, ()) if a <= cap[v]])
        if v:
            least[parent[v]] = max(least[parent[v]], value[v] if v in chosen else least[v])
    moved = 0
    for v in sorted((v for v in ranges if v not in chosen), key=lambda v: (-ranges[v][0], v)):
        u = parent[v] if v else -1
        while u >= 0 and u not in chosen:
            u = parent[u]
        _, youngest, oldest = ranges[v]
        age = min(max(value[v], least[v]), value[u] if u >= 0 else math.inf)
        if not youngest <= age <= oldest:
            continue
        value[v] = age
        chosen.add(v)
        moved += 1
        u = parent[v] if v else -1
        while u >= 0 and least[u] < age:
            least[u] = age
            u = parent[u]
    return moved


def main():
    living, fossils, g = load('living'), load('fossils'), load('graft')
    label, parent = living['label'], living['parent']
    n = len(parent)
    tree, groups = match.Tree(parent), match.Groups(fossils['groups'])
    kids = [0] * n
    for v in range(1, n):
        kids[parent[v]] += 1
    at = {l: v for v, l in enumerate(label)}
    above = [0] * n                 # the split that a point's line comes from
    for v in range(1, n):
        p = parent[v]
        above[v] = p if kids[p] > 1 or p == 0 else above[p]

    # How old is the oldest fossil in each hanging part, and how much does it count?
    oldest, count = {}, {}

    def dig(kind, t):
        if kind != 'group':
            s = fossils[kind][t]
            return s[4], 1, s[8]
        best, k, sure = 0, 0, True
        for kd, c, _ in g['kids'].get(t, ()):
            b, j, _ = dig(kd, c)
            best, k = max(best, b), k + (j if kd == 'group' else 0)
            k += kd != 'group'
        oldest[t], count[t] = best, k
        return best, k, False

    limits = collections.defaultdict(list)
    for (v, step), things in g['top'].items():
        by_genus = collections.Counter(fossils[k][t][0].split(' ')[0] for k, t, _ in things if k != 'group')
        for kind, t, p in things:
            age, k, unsure = dig(kind, t)
            if kind == 'group':
                w = .5 * (1 + math.log2(max(1, k))) if p else 5        # no p: placed by hand, with a source
            else:
                w = .5 / by_genus[fossils[kind][t][0].split(' ')[0]] * (.5 if unsure else 1)
            if p and is_uncertain(groups, t, p):
                w *= .3
            limits[above[v]].append((age, w))
    for t, (_, record) in g['ages'].items():         # species that died out recently and are in the living tree
        limits[above[t]].append((record[4], 2))
    log('fossil limits', sum(map(len, limits.values())), 'on splits', len(limits))

    # Published dates, and those checked by hand.
    value, weight, kind, ranges = {}, {}, {}, {}
    for l, (age, says, _) in load('published').items():
        v = at.get(l)
        if v is None or kids[v] < 2:
            continue
        value[v], weight[v], kind[v] = age, len(says), PUBLISHED
        if len(says) > 1:
            ranges[v] = len(says), min(says.values()), max(says.values())
    log('published dates on splits', len(value), 'of', sum(1 for k in kids if k > 1))
    species, hand = match.species(label, load('taxonomy')), {}
    for r in curated('key_dates.csv'):
        v = tree.meet(species[r['one']], species[r['other']])
        if v in hand:
            raise SystemExit(f"key_dates.csv: {r['what']} is the same split as {hand[v]['what']}")
        hand[v] = r
        value[v], weight[v], kind[v] = float(r['age']), 1000, HAND
        if r['kind'] == 'range':         # the drawn age may move up inside the published range, to stay older than the fossils
            fossil = [a for a, w in limits.get(v, ()) if w >= .5 and a <= float(r['older'])]
            value[v] = max([value[v]] + fossil)
        ranges.pop(v, None)
    chosen = best_set(parent, value, weight, limits)
    dropped = [v for v in value if v not in chosen]
    log('kept', len(chosen), 'contradicting others', len(dropped), 'of them by hand', [hand[v]['what'] for v in dropped if v in hand])
    log('moved within the range of their studies', move(parent, value, chosen, limits, ranges), 'of', sum(1 for v in dropped if v in ranges), 'with two or more studies')

    # Fossils that fit the kept dates are now fixed, and so are the dates. Fill in calculated dates between them.
    cap = [math.inf] * n
    for v in range(n):
        cap[v] = value[v] if v in chosen else cap[parent[v]] if v else math.inf
    limits2 = {v: [(a, 1e4) for a, _ in x if a <= cap[v]] for v, x in limits.items()}
    value2 = {v: value[v] for v in chosen}
    weight2 = {v: 1e6 for v in chosen}
    calculated = {at[l]: a for l, (a, leans) in load('duke').items() if leans == 0 and l in at}
    tried = 0
    for v, a in calculated.items():
        if v not in value2 and kids[v] > 1 and a > 0 and v not in value:
            value2[v], weight2[v] = a, 1
            tried += 1
    chosen2 = best_set(parent, value2, weight2, limits2)
    assert chosen <= chosen2, len(chosen - chosen2)
    log('calculated dates tried', tried, 'fit', len(chosen2) - len(chosen))

    age, kinds = {}, {}
    for v in chosen2:
        age[v] = value2[v]
        kinds[v] = kind[v] if v in chosen else CALCULATED
    for v in range(1, n):                 # nothing may contradict
        u = above[v]
        while u and u not in age:
            u = above[u]
        if v in age and u in age and age[v] > age[u]:
            raise SystemExit(f'{label[v]} is older than {label[u]}')
    unfit = [v for v in value if v not in chosen and v not in hand]       # no published date of these splits fits
    save('settled', dict(age=age, kind=kinds, hand=hand, unfit=unfit, oldest=oldest, count=count, above=above))
    k = collections.Counter(kinds.values())
    log('splits', sum(1 for x in kids if x > 1), 'published', k[PUBLISHED] + k[HAND], 'calculated', k[CALCULATED])


if __name__ == '__main__':
    main()
