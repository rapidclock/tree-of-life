"""Read the median tree of Duke et al. 2026: one calculated age for every branching point it shares with Open Tree.

The study fixed the points that had published dates and spread the others evenly in between. So each calculated age
leans on the fixed points around it. Some of those came from sources we leave out (see date_studies_left_out.csv and
dates_left_out.csv):
- leaning on TimeTree's 2015 tree: kept out of the public data, saved separately for the version behind the login
  (calculated_private.csv.gz in the work folder, for timetree.py);
- leaning on a wrong, doubtful or test entry: not used at all.

Points the study added itself are named "mrcapoly" (made up to split a group with unknown order) or "mrcaimp" (made up
while moving species). Neither is a real branching point, so both are left out here.
"""
import csv
import gzip
import os
import re

import dates
from common import WORK, load, log, raw, save


def read_newick_with_lengths(path):
    """Parents first. Returns parent, label, length to parent."""
    text = open(path, encoding='utf8').read().strip()
    tokens = re.findall(r'[(),;]|[^(),;]+', text)
    parent, label, length, stack, node = [-1], [''], [0.0], [], 0
    for t in reversed(tokens[:-1]):
        if t == ')':
            stack.append(node)
            parent.append(node); label.append(''); length.append(0.0)
            node = len(parent) - 1
        elif t == ',':
            parent.append(stack[-1]); label.append(''); length.append(0.0)
            node = len(parent) - 1
        elif t == '(':
            node = stack.pop()
        else:
            name, _, dist = t.rpartition(':') if ':' in t else (t, '', '0')
            label[node], length[node] = name, float(dist)
    return parent, label, length


def main():
    parent, label, length = read_newick_with_lengths(raw('duke_tree.tre'))
    n = len(parent)
    log('points in the study tree', n)
    # Every living tip is at age 0, so an age is the distance down to any tip.
    age, seen = [0.0] * n, [False] * n
    worst = 0.0
    kids = [0] * n
    for v in range(n - 1, 0, -1):
        p = parent[v]
        kids[p] += 1
        a = age[v] + length[v]
        if seen[p]:
            worst = max(worst, abs(age[p] - a))
        else:
            age[p], seen[p] = a, True
    log('root age', round(age[0], 3), 'largest disagreement between two paths to the same point', worst)
    tail = [x.rsplit('_', 1)[-1] for x in label]
    real = [kids[v] and tail[v].startswith(('ott', 'mrcaott')) for v in range(n)]   # mrcapoly and mrcaimp fail this
    # leans[v]: 0 on nothing we leave out, 1 on TimeTree 2015, 2 on a wrong entry, 3 on both
    source = dates.raw_medians()
    fixed, leans = [False] * n, [0] * n
    fixed[0] = True
    for v in range(n):
        m = source.get(tail[v]) if real[v] else None
        if m and abs(m[0] - age[v]) < 0.002:
            fixed[v] = True
            same = lambda x: x is not None and abs(x - m[0]) <= 0.005 * m[0]
            leans[v] = 0 if same(m[2]) else 1 if not same(m[1]) else 2
            if leans[v] == 1 and m[1] is not None and not (m[2] is not None and abs(m[2] - m[1]) <= 0.005 * m[1]):
                leans[v] = 3
    # The oldest fixed point below each point (or the present) sets the even spacing.
    below = [(0.0, 0)] * n
    for v in range(n - 1, 0, -1):
        me = (age[v], leans[v]) if fixed[v] else below[v]
        if me > below[parent[v]]:
            below[parent[v]] = me
    ages, count = {}, {}
    for v in range(1, n):
        if not fixed[v]:
            leans[v] = leans[parent[v]] | below[v][1]
        if real[v] and not fixed[v]:
            ages[tail[v]] = (age[v], leans[v])
            count[leans[v]] = count.get(leans[v], 0) + 1
    log('points of the study', sum(1 for k in kids if k), 'real', sum(map(bool, real)), 'fixed by published dates', sum(1 for v in range(n) if fixed[v] and real[v]))
    log('calculated ages by what they lean on (0 fine, 1 TimeTree 2015, 2 wrong entry, 3 both)', count)
    save('duke', ages)
    here = set(load('living')['label'])
    with gzip.open(os.path.join(WORK, 'calculated_private.csv.gz'), 'wt', newline='') as f:
        table = csv.writer(f)
        table.writerow(('open_tree_point', 'age_ma'))
        table.writerows((name, round(a, 4)) for name, (a, on) in ages.items() if on == 1 and name in here)


if __name__ == '__main__':
    main()
