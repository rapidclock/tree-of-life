"""The date picker must always find the best set that has no contradictions, and then room for every other date that has some. Compared with trying everything."""
import itertools
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from settle import best_set, move  # noqa: E402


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


def room(parent, value, limits, chosen, v):
    """The youngest and the oldest age that v can have beside the chosen dates, and the fossils that fit those."""
    cap = lambda u: next((value[x] for x in up(parent, u) if x in chosen), float('inf'))
    inside = [u for u in range(len(parent)) if v in up(parent, u)]
    least = [value[u] for u in inside if u in chosen and u != v] + [age for u in inside for age, _ in limits.get(u, ()) if age <= cap(u)]
    return max(least, default=0), cap(parent[v]) if v else float('inf')


def up(parent, v):
    while v >= 0:
        yield v
        v = parent[v]


def test_dates_move_only_as_far_as_their_studies_allow():
    rnd, moved = random.Random(2), 0
    for _ in range(600):
        n = rnd.randint(2, 12)
        parent = [-1] + [rnd.randrange(v) for v in range(1, n)]
        middle = {v: rnd.randint(1, 20) for v in range(n) if rnd.random() < .8}
        studies = {v: rnd.randint(1, 4) for v in middle}
        ranges = {v: (studies[v], middle[v] - rnd.randint(0, 6), middle[v] + rnd.randint(0, 6)) for v in middle if studies[v] > 1}
        limits = {v: [(rnd.randint(1, 20), .5) for _ in range(rnd.randint(1, 2))] for v in range(n) if rnd.random() < .3}
        value = dict(middle)
        before = best_set(parent, value, studies, limits)
        fits = total(parent, value, {v: 0 for v in value}, limits, before)
        chosen = set(before)
        moved += move(parent, value, chosen, limits, ranges)
        # nothing contradicts, no fossil is left out for it, and only dates of two or more studies moved, within their range
        now = total(parent, value, {v: 0 for v in value}, limits, chosen)
        assert now is not None and now >= fits, (parent, middle, limits)
        for v in value:
            if v in before or v not in chosen:
                assert value[v] == middle[v]
            else:
                assert ranges[v][1] <= value[v] <= ranges[v][2]
        # and there is no room left for any other
        for v in set(ranges) - chosen:
            young, old = room(parent, value, limits, chosen, v)
            assert max(young, ranges[v][1]) > min(old, ranges[v][2]), (v, parent, middle, limits)
    assert moved > 100


def test_a_moved_date_goes_to_the_nearest_age_that_fits():
    # a split of 50 million years, one inside it that three studies put at 40, 60 and 80, and a fossil of 45 million years in there
    value = {0: 50, 1: 60}
    chosen = {0}
    assert move([-1, 0, 1], value, chosen, {1: [(45, 1)]}, {1: (3, 40, 80)}) == 1 and value[1] == 50 and chosen == {0, 1}
    value = {0: 50, 1: 60}
    assert move([-1, 0, 1], value, {0}, {}, {1: (3, 55, 80)}) == 0 and value[1] == 60
