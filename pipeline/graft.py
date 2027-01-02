"""Step 5. Put the extinct species into the living tree, using the Paleobiology Database's own family tree.

A fossil group with living members is found in the living tree by name (match.py) or by where its living members meet.
Dinosauria, for one, has only birds alive today, so it goes on the line that leads to birds, above the birds themselves.
A group with no living members keeps its own inner family tree and hangs from the smallest group known to contain it.
"""
import collections

import match
import status
from common import LEVEL, SAME, SMALL, curated, load, log, ott, save


def older_names(living):
    """Older name -> the name that the tree has for this species."""
    return {x: name for name, older in living['also'].items() for x in older}


def wrong_older_names(found, groups, tax):
    """Groups that were found by an older name, although they hold the group that has this name. Open Tree's list has Pinnipedia as an older
    name of Phocidae, the true seals. But the fossil database has the Phocidae in Pinnipedia, beside the sea lions and the walrus."""
    name = lambda t: SAME.get(groups.name(t), groups.name(t))
    now = {t: tax[o][0] for t, (_, _, o) in found.items() if o in tax}
    return {a for t in now if now[t] == name(t) for a in groups.above(t) if a in now and found[a][2] == found[t][2] and now[a] != name(a)}


def alone(tree, groups, found, branch, t):
    """Does a branch of the living tree hold this group and no other known one? Its parts and the larger groups around it do not count."""
    around = {t, *groups.above(t)}
    return all(a in around or t in groups.above(a) for a, (v, _, _) in found.items() if tree.inside(v, branch))


def spots(tree, groups, fossils, found, order, label, tax, older={}):
    """group -> living tree point that holds its living members best.

    Both databases disagree now and then about a single member, so the best point is the one where the known groups
    inside it and the known members of the group overlap most, not simply the point where all members meet.
    """
    species = {}
    for v, l in enumerate(label):
        o = ott(l)
        if o and tax[o][1] == 'species':
            species.setdefault(tax[o][0], v)
    members = collections.defaultdict(list)      # living species sitting directly in a group
    skipped = 0
    for name, g in fossils['living'].values():
        v, g = species.get(name, species.get(older.get(name))), groups.real(g)
        if v is None or g not in groups.g:
            continue
        above = {groups.g[a][0] for a in groups.above(g) if 3 < groups.level(a) <= 15}
        u = v
        while u >= 0 and not (label[u].startswith('ott') and u != v and tax[ott(label[u])][0] in above):
            u = tree.parent[u]
        if u >= 0:
            members[g].append(v)
        else:
            skipped += 1
    log('living species linked', sum(map(len, members.values())), 'same name but another organism', skipped)

    # How many known groups lie inside each branch: counted over the tree's own order.
    n = len(label)
    at = [0] * (n + 1)
    for v, _, _ in found.values():
        at[tree.first[v] + 1] += 1
    for i in range(n):
        at[i + 1] += at[i]
    known = lambda v: at[tree.first[v] + tree.size[v]] - at[tree.first[v]]

    spot, weight, note, wrong = {}, {}, {}, wrong_older_names(found, groups, tax)

    def size_of(v):
        """The rank, as a number, of the smallest named group around a point."""
        while v and not (ott(label[v]) and tax[ott(label[v])][1] in LEVEL):
            v = tree.parent[v]
        return LEVEL[tax[ott(label[v])][1]] if v else 22

    def best(points, t):
        """The branch that overlaps most with a group's members, and how well: 1 is a perfect fit."""
        total = sum(w for _, w in points)
        up = [found[a][0] for a in groups.above(t) if a in found]
        v = max(points, key=lambda x: (x[1], x[0]))[0]
        k, last, top = sum(w for u, w in points if tree.inside(u, v)), -1, (-1, 0, 0)
        while True:
            if k != last:
                others = max(0, known(v) - sum(1 for a in up if tree.inside(a, v)) - k)
                top = max(top, (k / (total + others), -tree.size[v], v))
                last = k
            if k == total or v == 0:
                return top[2], top[0]
            v = tree.parent[v]
            k = sum(w for u, w in points if tree.inside(u, v))

    for t in reversed(order):
        inner = [(spot[c], weight[c]) for c in groups.kids[t] if c in spot]
        inner += [(spot[d], weight[d]) for c in groups.kids[t] if c in note for d in groups.kids[c] if d in spot] + [(v, 1) for v in members.get(t, ())]
        weight[t] = sum(w for _, w in inner) + (t in found)
        fit = 1
        if t in found:
            v, how, _ = found[t]
            if t in wrong:
                u = v
                for x, _ in inner:
                    u = tree.meet(u, x)
                v = u if alone(tree, groups, found, u, t) else v
            out = sum(w for u, w in inner if not tree.inside(u, v))
            spot[t] = v
            if out > 0.5 * sum(w for _, w in inner) and len(inner) > 1:
                u, fit = best(inner, t)
                if tree.inside(v, u) or weight[t] > 8:
                    spot[t] = u
                else:                  # a few members filed elsewhere do not move a group that both databases have
                    fit = 1
            elif how and inner:        # scattered in Open Tree, but perhaps not the members that both databases know
                u, fit = best(inner, t)
                if how == 1 and u != v and tree.inside(u, v) and tree.size[u] * 2 < tree.size[v]:
                    fit = 1            # they know too few members to tell: use the branch that holds most of the group
                elif fit >= .5:
                    spot[t] = u
                else:
                    note[t] = 'not one branch'
            elif how:
                note[t] = 'not one branch'
        elif inner:
            spot[t], fit = best(inner, t)
            wide = groups.level(t) - size_of(spot[t])
            if weight[t] <= 6 and groups.level(t) >= LEVEL['superfamily'] and wide >= (5 if groups.g[t][1] in LEVEL else 8):
                note[t] = 'too few living members known'        # one living genus does not tell where a whole order belongs
        if fit < .5:
            note[t] = 'not one branch'
        if t in note:           # its living members are scattered: let it hang from its own larger group instead
            del spot[t]
    return spot, weight, note


MAJOR = [3, 7, 11, 15, 18, 21]       # genus, family, order, class, phylum, kingdom


def steps(small, large):
    """How many of the main ranks lie between two levels: species to genus is 1, species to family is 2."""
    return sum(1 for m in MAJOR if small < m <= large)


def home(s, groups, genus):
    """The group that a fossil species belongs to. Some are listed under a broad group although the database knows their genus.
    But two genera can have one name: a fossil tree Nicolia, listed under the flowering plants, is not in the snail genus Nicolia."""
    p = groups.real(s[1])
    g = genus.get(s[0].split(' ')[0], 0)
    if ' ' in s[0] and g and (p not in groups.g or groups.level(p) > LEVEL['family'] and groups.g[p][1] not in ('genus', 'subgenus') and p in groups.above(g)):
        return g
    return p


def known_genera(groups):
    """Name of a genus -> its number, or 0 if several genera have this name. One genus that the database has twice counts once."""
    genus = {}
    for t, x in groups.g.items():
        if x[1] == 'genus':
            t = groups.real(t)
            genus[x[0]] = t if genus.get(x[0], t) == t else 0
    return genus


def genera_twice(fossils, groups, skip, moved):
    """Entries for a whole genus that are not needed. A genus gets one if the database has no species of it. But some genera are in the
    database twice, and the other one has species, or is without any too. And some species are moved into a genus by hand."""
    full = set()
    for t, s in fossils['species'].items():
        hand = moved.get(s[0], '')
        g = groups.real(groups.one(hand) if ' #' in hand else s[1])
        while g in groups.g and groups.g[g][1] == 'subgenus':
            g = groups.g[g][2]
        if t not in skip:
            full.add(g)
    other = {t: groups.real(t) for t in fossils['genera']}
    return {t for t, g in other.items() if g in full or g != t and g in fossils['genera']}


def is_uncertain(groups, t, parent):
    """Is only a much larger group known? A species listed straight under its order, for one, has no known family."""
    if parent not in groups.g:
        return True
    rank = groups.g[parent][1]
    up = groups.level(parent)
    if rank not in LEVEL:                        # a group without a rank, such as Dinosauria, is a precise statement
        return up > LEVEL['class'] or groups.g[parent][0] in match.BROAD
    return steps(groups.level(t) if t in groups.g else 1, up) > (2 if t in groups.g else 1)


def order_along_line(tree, groups, spot, found, in_species):
    """Several groups can share one living point: Archosauria, Dinosauria and Aves all have only birds and crocodiles or
    birds alive. The innermost is the living group itself; the others sit on the line that leads to it, 1, 2, 3... steps out.

    A group that has the name of the living point is the living point, and so is everything inside it.
    """
    at = collections.defaultdict(list)
    for t, v in spot.items():
        at[v].append(t)
    step = {}
    for v, some in at.items():
        base = 1 if in_species[v] else 0
        for t in some:
            step[t] = base
        above = {t: groups.above(t) for t in some}
        some = sorted(some, key=lambda t: -len(above[t]))
        named = [t for t in some if t in found and found[t][0] == v and found[t][1] == 0]
        here = set(above[named[0]]) & set(some) | {named[0]} if named else set(some)
        for t in some:
            if t not in here:
                continue
            for a in above[t]:
                if a in here:
                    step[a] = max(step[a], step[t] + (groups.g[t][1] != 'subgenus'))
                    break
    return step


def main():
    living, fossils, m, tax = load('living'), load('fossils'), load('match'), load('taxonomy')
    label = living['label']
    tree, groups = match.Tree(living['parent']), match.Groups(fossils['groups'])
    older = older_names(living)
    spot, weight, note = spots(tree, groups, fossils, m['found'], m['order'], label, tax, older)
    log('groups with a place in the living tree', len(spot), collections.Counter(note.values()))

    n = len(label)
    in_species = bytearray(n)
    by_name = {}
    for v in range(n):
        o = ott(label[v])
        in_species[v] = (v and in_species[tree.parent[v]]) or (o and tax[o][1] == 'species')
        if o and (tax[o][0] not in by_name or tree.size[v] > tree.size[by_name[tax[o][0]]]):
            by_name[tax[o][0]] = v
    for t, v in spot.items():            # never inside a living species
        while in_species[v] and in_species[tree.parent[v]]:
            v = tree.parent[v]
        spot[t] = v
    stem = {}
    for t, name in groups.stem.items():
        name, far = name.replace(', further out', ''), ', further out' in name
        stem[t] = (by_name[name], 200 if far else 100)
        spot.pop(t, None)
    step = order_along_line(tree, groups, spot, m['found'], in_species)

    # A fossil species that is also in the living tree: either it died out recently and is kept there, or the databases
    # disagree. Both ways it must not appear twice. A coral and a tree may share a name, so the larger group must match.
    same = {r['fossil']: r['in_tree'] for r in curated('same_species.csv')}
    ages, twice, skip, renamed = {}, [], set(), {}

    def related(v, t):
        above = {SAME.get(groups.g[a][0], groups.g[a][0]) for a in [t] + groups.above(t) if a in groups.g} - match.BROAD
        while v:
            o = ott(label[v])
            if o and tax[o][1] not in SMALL and tax[o][0] in above:
                return True
            v = tree.parent[v]
        return False

    for t, s in list(fossils['species'].items()) + list(fossils['genera'].items()):
        name = status.plain(s[0])
        if t in fossils['namesakes']:   # another organism with this name
            continue
        v, newer = by_name.get(same.get(name, name)), None
        if v is None:                   # the dire wolf: Aenocyon dirus here, still Canis dirus in the living tree
            v = newer = next((by_name[a] for a in fossils['alt'].get(t, ()) if by_name.get(a) in living['gone']), None)
        if v is None:                   # an older name of a living species
            v = by_name.get(older.get(name))
        now = fossils['newer'].get(t)   # the same, but only the Catalogue of Life knows it
        if v is None:
            v = by_name.get(now, by_name.get(older.get(now)))
        if v is not None and (now or related(v, groups.real(s[1]))):
            skip.add(t)
            tips = [x for x in living['gone'] if tree.inside(x, v)]
            if ' ' not in name:
                continue
            if tips:
                for x in tips:
                    ages[x] = (t, s)
                if newer is not None:
                    renamed[ott(label[v])] = s[0]
            else:
                twice.append((name, s[3:7]))
    log('extinct species also in the living tree: died out recently', len(ages), 'listed as living there', len(twice), 'under a newer name', len(skip & fossils['newer'].keys()))

    # Fossils that are left out: the same organism under another name, or an entry that is about something else.
    for r in curated('fossils_left_out.csv'):
        t = int(r['number'])
        if (fossils['species'].get(t) or fossils['genera'].get(t) or [''])[0] != r['name']:
            raise SystemExit(f"fossils_left_out.csv: not found: {r['name']}")
        skip.add(t)
    moved = {r['species']: r['belongs_in'] for r in curated('fossil_species.csv') if not r['belongs_in'].startswith('= ')}
    skip |= genera_twice(fossils, groups, skip, moved)
    genus = known_genera(groups)

    # Climb from each species to the first group with a place in the living tree.
    top, kids, lost = collections.defaultdict(list), collections.defaultdict(list), collections.Counter()
    seen = {}

    def climb(t):
        """Puts group t under its parent, and that one under its own, until the living tree is reached. False: never."""
        if t in seen:
            return seen[t]
        if t in stem:
            top[stem[t]].append(('group', t, 0))
            ok = True
        elif t not in groups.g:
            ok = False
        else:
            p = groups.g[t][2]
            if p in spot and p not in stem:
                top[spot[p], step[p]].append(('group', t, p))
                ok = True
            else:
                ok = climb(p)
                if ok:
                    kids[p].append(('group', t, p))
        seen[t] = ok
        return ok

    for kind in ('species', 'genera'):
        for t, s in fossils[kind].items():
            if t in skip:
                continue
            p, hand = home(s, groups, genus), moved.pop(s[0], '')
            if ' #' in hand:                # placed by hand, in another group of the Paleobiology Database
                p, hand = groups.real(groups.one(hand)), ''
            if hand:                        # ... or in a group of the living tree
                top[by_name[hand], 0].append((kind, t, 0))
            elif p in spot and p not in stem:
                top[spot[p], step[p]].append((kind, t, p))
            elif climb(p):
                kids[p].append((kind, t, p))
            else:
                a = p
                while groups.name(a) and groups.g[a][2] in groups.g:
                    a = groups.g[a][2]
                lost[groups.name(a)] += 1
    if moved:
        raise SystemExit(f'fossil_species.csv: not found: {list(moved)}')
    log('extinct species and genera placed', sum(len(x) for x in top.values()) + sum(len(x) for x in kids.values()),
        'hanging points', len(top), 'without any known larger group', sum(lost.values()), lost.most_common(12))
    save('graft', dict(spot=spot, weight=weight, step=step, note=note, top=dict(top), kids=dict(kids), ages=ages, twice=twice, renamed=renamed, lost=lost))


if __name__ == '__main__':
    main()
