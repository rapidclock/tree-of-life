"""Between which ages can the dates of a study be used? Writes curated/date_limits.csv. Run it by hand after the step dated_trees when the studies change.

This is our own comparison. It uses nothing but data that anybody can download. It tests every study of curated/dated_trees.csv, and the plant tree of
2013 (ot_311): that one dates a third of all splits in the collection, and its young dates are far from those of everybody else.

The rule: take the splits that the study and at least one other study date. Compare its date with the middle of the others. Look at young, older and old
dates by themselves. Where less than half of them lie within a factor of two of the others, the study is not used: from the youngest dates on, up to the
first ages where at least half do, and the same from the oldest dates on. Splits inside genera are judged by themselves if there are enough of them.
One study's limits change what the others are compared with, so this repeats until nothing changes.
"""
import collections
import csv
import math
import os
import statistics

import dates
from common import CURATED, curated, load, log

ALSO = ['ot_311']
AGES = [0, 1, 2, 5, 10, 20, 50, 100, math.inf]
FEW = 10                # so many dates at least in one band of ages, else it joins the next older one, and at least so many for a whole study
MANY = 50               # so many dates at least inside and outside genera, else both are judged together
NOTE = '''# The ages between which we use the dates of a study. Made by date_limits.py, which explains the rule.
# from, to: million years, by the study's own date. Empty: no limit. where: inside genera (the split of the genus itself counts too), outside genera, or everywhere.
# compared: for each range of ages, how many dates could be compared with other studies, and how many of them lie within a factor of two of the middle of the others.
'''


def bands(pairs):
    """pairs: (age by the study, middle of the others) -> [(from, to, how many, how many within a factor of two)]"""
    out, now, start = [], [], 0
    for begin, end in zip(AGES, AGES[1:]):
        now += [x for x in pairs if begin <= x[0] < end]
        if len(now) >= FEW or end == math.inf and now:
            if len(now) < FEW and out:              # too few at the old end: they join the band before
                start, _, before = out.pop()
                now = before + now
            out.append((start, end, now))
            now, start = [], end
    return [(a, b, len(x), sum(.5 <= y / z <= 2 for y, z in x)) for a, b, x in out]


def ends(table):
    """(from, to) of the ages in which at least half of the dates agree. (0, 0) if there are none."""
    good = [i for i, (_, _, n, close) in enumerate(table) if close * 2 >= n]
    if not good:
        return 0, 0
    return table[good[0]][0], math.inf if good[-1] == len(table) - 1 else table[good[-1]][1]


def work_out(own, tested, wide, source_of):
    """own: study -> {label: age}. Returns (study, outside genera?) -> (from, to), and the bands behind them."""
    limits = {(s, w): (0, math.inf) for s in tested for w in (True, False)}
    for again in range(40):
        used = collections.defaultdict(dict)
        for s, ages in own.items():
            for label, age in ages.items():
                first, last = limits.get((s, label in wide), (0, math.inf))
                if first <= age < last:
                    used[label][s] = age
        new, tables = {}, {}
        for s in tested:
            pairs = {True: [], False: []}
            for label, age in own[s].items():
                others = [x for t, x in used[label].items() if t not in (s, source_of.get(s)) and not dates.same(x, age)]
                if others:
                    pairs[label in wide].append((age, statistics.median(others)))
            if min(map(len, pairs.values())) < MANY:
                pairs = dict.fromkeys(pairs, pairs[True] + pairs[False])
            for w, x in pairs.items():
                tables[s, w] = bands(x)
                new[s, w] = ends(tables[s, w])
        if new == limits:
            log('the limits stay the same after', again, 'rounds')
            return limits, tables
        limits = new
    raise SystemExit('The limits keep changing')


def main():
    tested = [r['study'] for r in curated('dated_trees.csv')] + ALSO
    here, wide, source_of = set(load('living')['label']), dates.outside_genera(), dates.same_source()
    own = collections.defaultdict(lambda: collections.defaultdict(list))
    verdict = dates.judge(wide, {})
    for label, rows in dates.every_date().items():
        for source, age in rows:
            if label in here and verdict(label, source, age) == dates.USED:
                own[source.split('@')[0]][label].append(age)
    own = {s: {label: statistics.median(x) for label, x in ages.items()} for s, ages in own.items()}
    limits, tables = work_out(own, tested, wide, source_of)
    show = lambda x: '' if x in (0, math.inf) else x
    with open(os.path.join(CURATED, 'date_limits.csv'), 'w', encoding='utf8', newline='') as f:
        f.write(NOTE)
        table = csv.writer(f, lineterminator='\n')
        table.writerow(('study', 'where', 'from', 'to', 'compared'))
        for s in sorted(tested, key=lambda s: -len(own[s])):
            together = tables[s, True] == tables[s, False]
            for w, where in ((True, 'everywhere'),) if together else ((True, 'outside genera'), (False, 'inside genera')):
                n = sum(x[2] for x in tables[s, w])
                if n < FEW or limits[s, w] == (0, 0):
                    log('NOT USABLE:', s, where, tables[s, w])
                first, last = limits[s, w]
                table.writerow((s, where, *((0, 0) if last == 0 else (show(first), show(last))),
                                '; '.join(f'{a} to {b}: {close} of {n}' if b < math.inf else f'from {a} on: {close} of {n}' for a, b, n, close in tables[s, w])))


if __name__ == '__main__':
    main()
