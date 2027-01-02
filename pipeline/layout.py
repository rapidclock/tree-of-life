"""Step 9. What each point shows, the order of branches, and where points sit when the tree is drawn.

A drawing position runs from 0 (start of life) to 1 (today). Points with a date sit at that date. Points without one are
spread evenly between the dated points around them, and never later than the oldest fossil below them. That is only for
drawing: the site must show such points as undated.
"""
import re

from common import RANK_NO, SCALE, curated, load, log, ott, save

SAMPLE = re.compile(r"\b(sp|spp|cf|aff|nr|nov|indet|gen)\b\.?|\d|['\"\[]|uncultured|unidentified|environmental|symbiont|unclassified", re.I)
EXTINCT, FORM, CROSS, SAMPLE_, UNLISTED, FOSSIL_ID, RECENT, DOUBT = 1, 2, 4, 8, 16, 32, 64, 128
APART = 16            # a group of the fossil database that has only fossils here, but living members elsewhere on the tree, see apart.py. UNLISTED is for living organisms
OTHER_RANK = {'varietas': 'variety', 'no rank - terminal': 'strain or sample', 'no rank': '', 'infraspecificname': 'subspecies'}


def stored(pos):
    """A drawing position as it is in the files, in 2 bytes. Rounded down, so that no split is drawn later than a fossil of the same age on one of its branches."""
    return int(pos * 65535 + 1e-6)


def position(age):
    """Drawing position of an age in millions of years."""
    for (a, x), (b, y) in zip(SCALE, SCALE[1:]):
        if age >= b:
            return min(1., max(0., x + (y - x) * (a - age) / (a - b)))
    return 1.


def positions(parent, kids, age, extinct, span):
    """Drawing positions of all points. Parents come before their branches.

    age: of each split, or None. extinct: is all of it extinct? span: life span of what is extinct, or None. It starts with the oldest age and
    ends with the youngest one."""
    n = len(parent)
    depth, height, pos, limit = [0] * n, [0] * n, [1.] * n, [None] * n
    for v in range(1, n):
        depth[v] = depth[parent[v]] + 1
    GAP = .002
    want = [1.] * n                                 # for extinct groups: just before the first fossil
    for v in range(n - 1, 0, -1):
        p = parent[v]
        if kids[v] and age[v] is not None:
            want[v] = position(age[v])
            below, h = [(want[v], depth[v])], 0
        elif extinct[v] and span[v]:
            want[v] = position(span[v][0]) if not kids[v] else min(want[c] for c in kids[v]) - GAP
            below, h = [(position(span[v][0]), depth[v])], 0
        else:
            below, h = limit[v], height[v] + 1 if kids[v] else 0
        if below:
            limit[p] = (limit[p] or []) + below
            if len(limit[p]) > 64:                  # for each depth only the earliest matters
                best = {}
                for x, d in limit[p]:
                    best[d] = min(best.get(d, 9), x)
                limit[p] = [(x, d) for d, x in best.items()]
        height[p] = max(height[p], h)
    for v in range(n):
        if not kids[v]:
            if span[v]:
                pos[v] = position(span[v][3])       # the line ends with the last fossil
            continue
        if age[v] is not None:
            pos[v] = position(age[v])
            continue
        p, up = parent[v], pos[parent[v]]
        if extinct[v] and span[v]:
            first = position(span[v][0])
            pos[v] = want[v] if want[v] > up else up + max(0., first - up) / (height[v] + 2)
            continue
        step = (1 - up) / (height[v] + 2)
        for x, d in limit[v] or ():
            step = min(step, (x - up) / (d - depth[p]))
        pos[v] = up + max(0., step)
    return pos


# Open Tree calls two large groups of the fungi h2007-1 and h2007-2. These are marks for a study of 2007, and not names.
NO_NAME = {('ott', 5584405), ('ott', 5576447)}


def main():
    P, living, fossils, names, g = load('placed'), load('living'), load('fossils'), load('names'), load('graft')
    tax, apart = load('taxonomy'), load('apart')
    parent, source = P['parent'], P['source']
    n = len(parent)
    kids = [[] for _ in range(n)]
    for v in range(1, n):
        kids[parent[v]].append(v)
    links, common = names['links'], names['common']

    def facts(s):
        """(scientific name, rank number) of one thing in either source."""
        if s[0] == 'ott':
            name, rank = tax[s[1]][:2]
        elif s[1] in fossils['groups']:
            name, rank = fossils['groups'][s[1]][:2]
        else:
            name, rank = fossils['species'][s[1]][0], 'species'
        rank = OTHER_RANK.get(rank, rank)
        return name, RANK_NO.get(rank, 0)

    # Several names can share one point (a family with one living species). Show the best known; for a tip, the species.
    species, famous = RANK_NO['species'], {(r['source'], int(r['id'])) for r in curated('well_known.csv') if r['id']}
    shown, others = [None if s in NO_NAME else s for s in source], {}
    for v, more in P['also'].items():
        ids = [s for s in more + [shown[v]] if s and s not in NO_NAME]
        if not ids:
            continue
        if not kids[v]:
            best = ([s for s in ids if facts(s)[1] == species] or ids)[-1]
        else:
            best = max(ids, key=lambda s: (s in famous, min(links.get(s, 0), 400), s in common, s[0] == 'ott', ids.index(s)))
        shown[v] = best
        seen, rest = {facts(best)[0]}, []
        for s in ids:
            if facts(s)[0] not in seen:
                seen.add(facts(s)[0])
                rest.append(s)
        if rest:
            others[v] = rest
    log('names chosen')

    # Life span of extinct tips, and of groups that died out completely.
    span, flags = [None] * n, bytearray(n)
    groups_like, crosses, gone, unlisted, ages = fossils['groups'], living['crosses'], living['gone'], living['unlisted'], g['ages']
    where_living = P['living']
    for v in range(n):
        s, f = shown[v], 0
        if not s:
            continue
        if s[0] == 'pbdb':
            f |= FOSSIL_ID
        if kids[v]:
            if s[0] == 'pbdb' and 'F' in str(groups_like[s[1]][4]):
                f |= FORM
        elif source[v][0] == 'pbdb':
            i = source[v][1]
            r = fossils['species'].get(i) or fossils['genera'].get(i)
            f |= EXTINCT | (FORM if r[2] else 0) | (DOUBT if r[8] or r[9] else 0)
            span[v] = tuple(r[3:7]) + (r[7],)
        else:
            t = where_living[v]
            name = facts(s)[0]
            if t in ages:
                f |= EXTINCT
                r = ages[t][1]
                span[v] = tuple(r[3:7]) + (r[7],)
            if t in gone:
                f |= EXTINCT | (RECENT if gone[t][1] == 'IUCN' else 0)         # the Red List knows what died out after the year 1500
            f |= (CROSS if t in crosses else 0) | (UNLISTED if t in unlisted else 0)
            if SAMPLE.search(name) or facts(s)[1] == RANK_NO['strain or sample']:
                f |= SAMPLE_
        flags[v] = f
        if s[0] == 'pbdb' and s[1] in apart:
            flags[v] |= APART
    tips, size = [0 if k else 1 for k in kids], [1] * n
    dead = [0 if k else int(bool(flags[v] & EXTINCT)) for v, k in enumerate(kids)]
    oldest = [x[1] if x else 0. for x in span]      # the age that the first fossil has at least
    for v in range(n - 1, 0, -1):
        p = parent[v]
        if kids[v] and tips[v] == dead[v]:
            flags[v] |= EXTINCT
            r = [span[c] for c in kids[v] if span[c]]
            if r:
                span[v] = (max(x[0] for x in r), max(x[1] for x in r), min(x[2] for x in r), min(x[3] for x in r), sum(x[4] for x in r))
        tips[p] += tips[v]
        dead[p] += dead[v]
        size[p] += size[v]
        oldest[p] = max(oldest[p], oldest[v])
    log('tips', tips[0], 'extinct', dead[0])

    date = P['date']
    pos = positions(parent, kids, [d and d[0] for d in date], [bool(f & EXTINCT) for f in flags], span)
    late = [v for v in range(1, n) if pos[v] < pos[parent[v]] - 1e-9]
    assert not late, (len(late), [(source[v], pos[v], pos[parent[v]]) for v in late[:5]])
    early = sum(1 for v in range(n) if kids[v] and oldest[v] and pos[v] > position(oldest[v]) + 1e-6)
    log('points drawn later than a fossil below them', early)

    # Order of branches: small ones first; long lists by name so that they read like an index.
    def by_name(v):
        return facts(shown[v])[0].lower() if shown[v] else '~'

    for v in range(n):
        k = kids[v]
        if len(k) < 2:
            continue
        ends = sum(1 for c in k if not kids[c])
        if ends == len(k):
            k.sort(key=by_name)
        elif len(k) <= 12:
            k.sort(key=lambda c: (tips[c], by_name(c)))
        else:
            k.sort(key=lambda c: (1, by_name(c)) if shown[c] else (0, -tips[c]))
    number, rim, stack = [0] * n, [0] * n, [0]
    while stack:
        v = stack.pop()
        i, a = number[v] + 1, rim[v]
        for c in kids[v]:
            number[c], rim[c] = i, a
            i += size[c]
            a += tips[c]
            stack.append(c)
    fame = [0] * n
    for v in range(n):
        if shown[v]:
            fame[v] = max(links.get(s, 0) for s in [shown[v]] + others.get(v, []))
    save('layout', dict(kids=kids, shown=shown, others=others, span=span, flags=bytes(flags), tips=tips, size=size, dead=dead, pos=pos,
                        number=number, rim=rim, fame=fame))
    log('done')


if __name__ == '__main__':
    main()
