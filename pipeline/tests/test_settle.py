"""The date picker must always find the best set that has no contradictions. Compared with trying every combination."""
import itertools
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from settle import best_set  # noqa: E402


def total(parent, value, weight, limits, chosen):
    """Support of a set, or None if an age goes up on the way to the living."""
    n, s = len(parent), 0
    cap = [float('inf')] * n
    for v in range(n):
        c = cap[parent[v]] if v else float('inf')
        if v in chosen:
            if value[v] > c:
                return None
            c, s = value[v], s + weight[v]
        cap[v] = c
        s += sum(w for age, w in limits.get(v, ()) if age <= c)
    return s


def test_against_every_combination():
    rnd = random.Random(1)
    for _ in range(400):
        n = rnd.randint(2, 11)
        parent = [-1] + [rnd.randrange(v) for v in range(1, n)]
        value = {v: rnd.randint(1, 9) for v in range(n) if rnd.random() < .8}
        weight = {v: rnd.randint(1, 4) for v in value}
        limits = {v: [(rnd.randint(1, 9), rnd.choice([.5, 1, 1.5])) for _ in range(rnd.randint(1, 3))] for v in range(n) if rnd.random() < .4}
        best = max(total(parent, value, weight, limits, set(c)) or 0 for k in range(len(value) + 1) for c in itertools.combinations(value, k))
        got = total(parent, value, weight, limits, best_set(parent, value, weight, limits))
        assert got is not None and abs(got - best) < 1e-6, (parent, value, weight, limits, got, best)
