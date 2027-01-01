"""Step 2. Extinct species from the Paleobiology Database: which ones to show, their group, and when they lived.

How long a species lasted is worked out from its single fossil records, in three steps:
1. Records with an unsure name ("cf.", "aff.", "?") are used only if there are no sure ones.
2. A record whose age window fully contains the window of a better-dated record adds nothing, so it is ignored.
3. In a species with 30 or more records, one or two records (at most 3%) that are older or younger than all the others
   are set aside. If there is also a gap in time between them and the others, 20 records and at most 5% are enough.
   They are nearly always old misidentifications (a 66 million year old megalodon, for one).
"""
import difflib
import re

import pandas as pd

import status
from common import curated, log, raw, save
from doubles import simple, stem
from finds import read_finds

UNSURE = {'cf.', 'aff.', '?', '"', 'informal', 'ex gr.', 'sensu lato'}


# Footprints and burrows. The database marks most of them, but not all.
TRACE_GROUPS = {'Ichnofossils', 'Chirotheriidae', 'Rotodactylidae', 'Rhynchosauroidae', 'Batrachopodidae', 'Ignotornidae', 'Ameghinichnidae',
                'Grallatoridae', 'Eubrontidae'}
TRACE_NAME = re.compile(r'ichn(us|ium|ites|ia)$')
NOT_A_TRACE = {'Stenichnus', 'Hyperstenichnus', 'Diichnia'}       # two beetles and a seed fern
MARKED_BY_MISTAKE = {'Procerithium', 'Taphrosphyini', 'Stigmellites', 'Condranema', 'Algites'}      # snails, turtles, moths, moss animals and algae


def core(windows):
    """Drop every window that fully contains a different, narrower one. windows: {(older, younger): records}"""
    keep = []
    for a, b in sorted(windows, key=lambda w: (w[0] - w[1], -w[0])):
        if not any(a >= c and b <= d for c, d in keep):
            keep.append((a, b))
    return keep


def ends(windows):
    """The age of the oldest fossil and of the youngest one, each as older and younger limit."""
    return max(a for a, b in windows), max(b for a, b in windows), min(a for a, b in windows), min(b for a, b in windows)


def set_aside(keep, windows, total, end):
    """Remove one or two stray records at one end (0 = oldest, 1 = youngest)."""
    if total < 20:
        return keep, 0
    order = sorted(keep, key=lambda w: -w[1]) if end == 0 else sorted(keep, key=lambda w: w[0])
    dropped = 0
    for i in range(min(2, len(order) - 1)):
        dropped += windows[order[i]]
        if dropped > 2 or dropped > 0.05 * total:
            break
        few = total >= 30 and dropped <= 0.03 * total
        rest = order[i + 1:]
        gap = min(w[1] for w in order[:i + 1]) - max(w[0] for w in rest) if end == 0 \
            else min(w[1] for w in rest) - max(w[0] for w in order[:i + 1])
        if gap > 0 or gap == 0 and few:
            return rest, dropped
    return keep, 0


def far_apart(windows):
    """Are there more than 30 million years without a find between two finds since the Cambrian? Hardly any species lives for so long
    without leaving a fossil in between, so one of the two is probably another species, and nobody knows which."""
    order = sorted(windows, reverse=True)
    return any(a[1] - b[0] > 30 and b[0] < 539 for a, b in zip(order, order[1:]))


def time_range(records):
    """records: list of (older, younger, unsure). Returns the four ages, record count, unsure flag, records set aside.

    The four ages: the oldest fossil is between first_old and first_young, the youngest between last_old and last_young.
    """
    sure = [r for r in records if not r[2]]
    used = sure or records
    windows = {}
    for a, b, _ in used:
        windows[a, b] = windows.get((a, b), 0) + 1
    keep = core(windows)
    keep, x = set_aside(keep, windows, len(used), 0)
    keep, y = set_aside(keep, windows, len(used), 1)
    return *ends(keep), len(records), not sure or far_apart(keep), x + y


AUTHOR = re.compile(r'\(?([^\d,]+?)(?: and | et al\b|,|(?= \d)).*?\b(1[6-9]\d\d|20\d\d)\b')        # the first one, and the year
GENUS = re.compile(r'[A-Z][\w-]+')          # and the subgenus
FAR = 25        # million years
# One word, author and year, but two species: the author described both at the same time, in two genera.
APART = [{357210, 357227},          # fishes, Acanthonotos licatae and Leuciscus licatae, Sauvage 1870
         {73957, 177102},           # snails, Holopea timida and Cyclonema (Cyclonemina) timidum, Perner 1903
         {147046, 164626}, {147046, 147100}]        # snails, Mitra limonensis and Mitra swainsoni limonensis, Olsson 1922: not sure


def same_species(taxa):
    """Entries of the database that are one species: written with two Latin endings, with and without a subgenus, or also under an
    older name of its genus. Their genus is the same today, and so are the second word, the first author and the year.

    That alone is not enough. Weaver called two snails washingtoniana in 1912, which are both in one genus today, and Meunier even
    described two flies as Aphiochaeta inflata in 1910. So entries stay apart if they started in different genera, if they are far
    apart in time, or if the author gave the word to other relatives in that year and no older name shows that both are one.

    Returns lists of entries. The one to use comes first: it has the current name of the genus, and the most finds."""
    accepted = {t: a for t, a in zip(taxa.taxon_no, taxa.accepted_no) if a == a}
    own = taxa[taxa.taxon_no == taxa.accepted_no]
    group = {t: (name, rank, accepted.get(p, p)) for t, name, rank, p in zip(own.taxon_no, own.accepted_name, own.accepted_rank, own.parent_no)}
    same = {}
    for t, author, finds in zip(own.taxon_no, own.taxon_attr.fillna(''), own.n_occs):
        name, rank, g = group[t]
        who = AUTHOR.match(author)
        if rank != 'species' or ' ' not in name or not who:
            continue
        for _ in range(3):                  # a species may sit in a subgenus
            if g in group and group[g][1] in ('species', 'subgenus'):
                g = group[g][2]
        if g in group and group[g][1] == 'genus':
            entry = (name.split(' ')[0] != group[g][0], -finds, int(t))
            same.setdefault((g, stem(name.split(' ')[-1]), *who.groups()), []).append(entry)
    same = {key: [t for _, _, t in sorted(some)] for key, some in same.items() if len(some) > 1}

    # All names of these entries, and of other species with the same word, author and year: entry -> genera and subgenera.
    genera, first = {key[1:]: {t: set(GENUS.findall(group[t][0])) for t in some} for key, some in same.items()}, {}
    for t, start, a, name, author in zip(taxa.taxon_no, taxa.orig_no, taxa.accepted_no, taxa.taxon_name.fillna(''), taxa.taxon_attr.fillna('')):
        who = AUTHOR.match(author)
        if who and a == a and ' ' in name and (word := (stem(name.split(' ')[-1]), *who.groups())) in genera:
            names = GENUS.findall(name)
            genera[word].setdefault(int(a), set()).update(names)
            if t == start and (name != group[a][0] or '(' not in author):           # a first name, as far as known
                first.setdefault(int(a), set()).add(names[0])
    ages = {t: (a, b) for t, a, b in zip(own.taxon_no, own.firstapp_max_ma, own.lastapp_min_ma) if a == a and b == b}
    kind = dict(zip(own.taxon_no, own['class'].fillna('')))

    def one(s, t, word):
        mine, its = genera[word][s], genera[word][t]
        if {s, t} in APART:
            return False
        if s in ages and t in ages and max(ages[s][1] - ages[t][0], ages[t][1] - ages[s][0]) > FAR:
            return False
        if s in first and t in first and not known(first[s], its) and not known(first[t], mine):
            return False
        return known(mine, its) or not any(o not in (s, t) and kind.get(o, '') in ('', kind[s]) for o in genera[word])

    sure = []
    for key, some in same.items():
        some = some[:1] + [t for t in some[1:] if one(some[0], t, key[1:])]
        if len(some) > 1:
            sure.append(some)
    return sure


def known(some, names):
    """Whether one of some genera is in a list, perhaps spelled slightly differently (Dapedium, Dapedius)."""
    return any(difflib.get_close_matches(name, names, 1, .87) for name in some)


def same_name(taxa):
    """Entries that are one species because the database has one name for both, whatever their genus is today: the same genus, second
    word, first author and year. Natica conradiana (Gabb 1864) and Natica (Gyrodes) conradiana (Gabb 1864) are listed under two
    genera, and Siphocypraea transitoria Olsson and Petit 1964 has a second entry without any larger group.

    The genus of one entry has to be in the names of the other, or both had the same name before. An older name with another subgenus
    is no proof: Conrad described a Byssoarca mississippiensis and an Arca mississippiensis in 1848, and the database has the first one
    as Arca (Byssoarca) mississippiensis. A former subspecies has to be from the same genus at first: Schuchert named an Orthoceras
    olorus baffinense and a Cycloceras baffinensis in 1900. Entries of two classes, or far apart in time, stay apart too.

    Returns lists of entries. The one to use comes first: it has a genus in the database, it is the species that its genus was named
    for, it was moved there after it was described (the author is in brackets), and it has the most finds."""
    accepted = {t: a for t, a in zip(taxa.taxon_no, taxa.accepted_no) if a == a}
    own = taxa[taxa.taxon_no == taxa.accepted_no]
    group = {t: (name, rank, accepted.get(p, p)) for t, name, rank, p in zip(own.taxon_no, own.accepted_name, own.accepted_rank, own.parent_no)}
    author, finds = dict(zip(own.taxon_no, own.taxon_attr.fillna(''))), dict(zip(own.taxon_no, own.n_occs))
    ages = {t: (a, b) for t, a, b in zip(own.taxon_no, own.firstapp_max_ma, own.lastapp_min_ma) if a == a and b == b}
    kind = {t: c for t, c in zip(own.taxon_no, own['class']) if c == c and c != 'NO_CLASS_SPECIFIED'}
    named_for = {t: stem(name.split(' ')[-1]) for t, name in zip(own.taxon_no, own.type_taxon) if isinstance(name, str)}

    def word_of(name, by):
        who = AUTHOR.match(by)
        return (stem(name.split(' ')[-1]), simple(who[1]), who[2]) if who and ' ' in name else None

    same = {}
    for t, (name, rank, _) in group.items():
        if rank == 'species' and (word := word_of(name, author[t])):
            same.setdefault(word, []).append(int(t))
    same = {word: some for word, some in same.items() if len(some) > 1}
    word = {t: w for w, some in same.items() for t in some}
    names = {t: set() for t in word}                    # the genera in all its names: ('Natica',), ('Natica', 'Gyrodes')
    first, part = {}, set()                             # the genus at first, and what was a subspecies then
    for t, start, a, name, by in zip(taxa.taxon_no, taxa.orig_no, taxa.accepted_no, taxa.taxon_name.fillna(''), taxa.taxon_attr.fillna('')):
        if a in word and word_of(name, by) == word[a]:
            names[a].add(tuple(GENUS.findall(name)))
            if t == start:
                first[a] = name.split(' ')[0]
                if stem([w for w in name.split(' ') if w[0].islower()][0]) != word[a][0]:
                    part.add(a)

    def one(s, t):
        if {s, t} in APART or part & {s, t} and first.get(s) != first.get(t):
            return False
        if s in ages and t in ages and max(ages[s][1] - ages[t][0], ages[t][1] - ages[s][0]) > FAR:
            return False
        if s in kind and t in kind and kind[s] != kind[t]:
            return False
        mine, its = (set(GENUS.findall(group[x][0])) for x in (s, t))
        return bool(mine & set().union(*names[t]) or its & set().union(*names[s]) or names[s] & names[t])

    def order(t):
        g = group[t][2]
        while g in group and group[g][1] == 'subgenus':
            g = group[g][2]
        return g not in group or group[g][1] != 'genus', named_for.get(g) != word[t][0], '(' not in author[t], -finds[t], t

    sure = []
    for some in same.values():
        left = sorted(some, key=order)
        while left:                                     # all that are one with the first, or with one of those
            found = left[:1]
            for s in found:
                found += [t for t in left if t not in found and one(s, t)]
            left = [t for t in left if t not in found]
            if len(found) > 1:
                sure.append(sorted(found, key=order))
    return sure


def listed_twice(taxa):
    """Lists of entries that are one species, by hand and by the two rules above. The one to use comes first."""
    own = taxa[(taxa.taxon_no == taxa.accepted_no) & (taxa.accepted_rank == 'species')]
    name = dict(zip(own.taxon_no.astype(int), own.accepted_name))
    number = {n: t for t, n in name.items()}
    sure = []
    for r in curated('fossil_species.csv'):
        if r['belongs_in'].startswith('= '):
            use, _, no = r['belongs_in'][2:].partition(' #')
            if name.get(int(no)) != use or r['species'] not in number:
                raise SystemExit(f"fossil_species.csv: not found: {r['species']} {r['belongs_in']}")
            sure.append([int(no), number[r['species']]])
    found = {}                                          # entry -> its list. Lists that share an entry become one
    for some in sure + same_species(taxa) + same_name(taxa):
        whole = [t for first in some if first in found for t in found[first]] + some
        whole = list(dict.fromkeys(whole))
        found.update((t, whole) for t in whole)
    return list({id(some): some for some in found.values()}.values())


def read_groups(taxa):
    """Where each number of the database leads to, and its groups: number -> (name, rank, group around it, living or extinct, marks).

    A group goes by the number of its first name (orig_no). A dozen of these numbers are also used for a later spelling of another
    group: 284566 is the subfamily Cetoniinae, and also "Cetonida", an old spelling of a tribe inside it. Where the database names the
    group around something, it always means the first one. Read the other way, that tribe is inside itself."""
    accepted = {int(t): int(a) for t, a in zip(taxa.taxon_no, taxa.accepted_no) if a == a}
    accepted.update((int(o), int(a)) for o, a in zip(taxa.orig_no, taxa.accepted_no) if a == a)
    groups = {}
    for t, o, a, name, rank, p, ext, fl in zip(taxa.taxon_no, taxa.orig_no, taxa.accepted_no, taxa.accepted_name, taxa.accepted_rank, taxa.parent_no,
                                               taxa.is_extant, taxa['flags'].fillna('')):
        if o == a and rank not in ('species', 'subspecies') and (t == a or int(a) not in groups):
            p = int(p) if p == p else 0
            groups[int(a)] = (name, rank if isinstance(rank, str) else 'unranked clade', accepted.get(p, p), ext, fl)
    if wrong := [g[0] for t, g in groups.items() if g[2] == t]:
        raise SystemExit(f'The Paleobiology Database has these groups inside themselves: {wrong}')
    return accepted, groups


def traces(groups):
    """Groups of footprints and burrows. What is inside them has no mark of its own in the database."""
    return {t for t, g in groups.items() if g[0] in TRACE_GROUPS or 'I' in g[4] and g[0] not in MARKED_BY_MISTAKE}


def main():
    taxa = pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)
    taxa = status.right_marks(taxa.drop_duplicates('taxon_no'))
    accepted, groups = read_groups(taxa)
    parent = {int(t): int(p) if p == p else 0 for t, p in zip(taxa.taxon_no, taxa.parent_no)}
    parent = {t: accepted.get(p, p) for t, p in parent.items()}

    occ = read_finds('accepted_no', 'accepted_rank', 'max_ma', 'min_ma', 'primary_reso', 'species_reso', wrong=True)
    occ = occ.dropna(subset=['accepted_no', 'max_ma', 'min_ma'])
    other_ages = set(occ.accepted_no[occ.changed].astype(int))          # groups with a find that has another age than in the database
    occ = occ[~occ.wrong]
    unsure = occ.primary_reso.isin(UNSURE) | occ.species_reso.isin(UNSURE)
    records = {}
    for t, r, a, b, u in zip(occ.accepted_no.astype(int), occ.accepted_rank, occ.max_ma, occ.min_ma, unsure):
        records.setdefault(parent.get(t, t) if r == 'subspecies' else t, []).append((a, b, u))
    log('fossil records', len(occ), 'for species', len(records))

    judge = status.Judge(status.pbdb_species(taxa))
    sp = taxa[(taxa.accepted_rank == 'species') & (taxa.difference.isna() | taxa.difference.isin(status.GOOD_NAME))]
    sp = sp.assign(own=sp.taxon_no == sp.accepted_no).sort_values('own', ascending=False).drop_duplicates('accepted_no')
    # Footprints, burrows and eggs have their own scientific names. They are not organisms, so they are left out.
    egg = {t for t, g in groups.items() if 'oolith' in g[0].lower()}
    trace = traces(groups)

    def inside(t, some):
        for _ in range(150):
            if t in some:
                return True
            if t not in groups:
                return False
            t = groups[t][2]
        return False

    def is_trace(name, flags, t):
        genus = name.split(' ')[0]
        return 'I' in flags or (TRACE_NAME.search(genus) and genus not in NOT_A_TRACE) or inside(t, trace)

    count = dict.fromkeys(['listed as living', 'judged living', 'footprint or burrow', 'egg', 'no dated fossil', 'kept'], 0)
    species, undated, namesakes, newer = {}, {}, set(), {}
    for t, name, p, ext, fl in zip(sp.accepted_no.astype(int), sp.accepted_name, sp.parent_no.fillna(0).astype(int), sp.is_extant, sp['flags'].fillna('')):
        p = accepted.get(p, p)
        if ext == 'extant':
            count['listed as living'] += 1
        elif is_trace(name, fl, p):
            count['footprint or burrow'] += 1
        elif 'oolith' in name or inside(p, egg):
            count['egg'] += 1
        elif t not in records:
            count['no dated fossil'] += 1
            undated[name] = (t, p, 'F' in fl)
        elif (alive := judge(status.plain(name))[0] == 'living') and not judge.namesake(status.plain(name)):
            count['judged living'] += 1
        else:
            count['kept'] += 1
            species[t] = (name, p, 'F' in fl) + time_range(records[t])
            if alive:           # the Catalogue of Life has another organism with this name, which is alive
                namesakes.add(t)
            elif judge.newer(status.plain(name)):
                newer[t] = judge.newer(status.plain(name))
    # A species that is listed twice is shown once, with the finds of both entries.
    twice = {}
    for some in listed_twice(taxa):
        use, *others = [t for t in some if t in species] or [0]
        for t in others:
            twice[t] = use, *species.pop(t)[:2]
            records[use] += records[t]
            if t in newer:
                newer.setdefault(use, newer.pop(t))
        if others:
            species[use] = species[use][:3] + time_range(records[use])
    count['kept'] -= len(twice)
    count['listed twice'] = len(twice)
    # Ranges that the database only gives roughly, or not at all, taken from published studies.
    by_species = {s[0]: t for t, s in species.items()}
    for r in curated('ranges.csv'):
        ages = tuple(float(r[k]) for k in ('first_old', 'first_young', 'last_old', 'last_young'))
        assert ages[0] >= ages[1] >= ages[3] and ages[0] >= ages[2] >= ages[3], r
        if r['species'] in by_species:
            s = species[by_species[r['species']]]
            species[by_species[r['species']]] = s[:3] + ages + (s[7], False, 0)
        else:
            t, p, form = undated[r['species']]
            species[t] = (r['species'], p, form) + ages + (0, False, 0)
            count['no dated fossil'] -= 1
            count['kept'] += 1
    log('species', count, 'sum', sum(count.values()), 'with the name of another organism', len(namesakes), 'with a newer name in the Catalogue of Life', len(newer))
    log('species with stray records set aside', sum(1 for s in species.values() if s[9]))

    # Extinct genera known only from fossils that nobody has named to species (or whose species have no dated fossil).
    # Not a genus whose species is shown in another one, because the database has it twice.
    seen = {s[1] for s in species.values()} | {p for _, _, p in twice.values()}
    for t in list(seen):            # a species may sit in a subgenus
        if t in groups:
            seen.add(groups[t][2])
    genera = {}
    rows = taxa[(taxa.taxon_no == taxa.accepted_no) & (taxa.accepted_rank == 'genus') & (taxa.is_extant == 'extinct') & taxa.firstapp_max_ma.notna()]
    known = {name.split(' ')[0] for name in [s[0] for s in species.values()] + [name for _, name, _ in twice.values()]}
    for t, name, p, fl, a, b, c, d, k in zip(rows.taxon_no.astype(int), rows.accepted_name, rows.parent_no.fillna(0).astype(int), rows['flags'].fillna(''),
                                             rows.firstapp_max_ma, rows.firstapp_min_ma, rows.lastapp_max_ma, rows.lastapp_min_ma, rows.n_occs):
        if t in seen or name in known or is_trace(name, fl, t) or '(' in name or 'oolith' in name.lower() or inside(t, egg):
            continue
        if t in other_ages:             # the summary in the database counts the find with its wrong age
            a, b, c, d = ends(core({r[:2]: 1 for r in records[t]}))
        genera[t] = (name, accepted.get(p, p), 'F' in fl, a, b, c, d, int(k), False, 0)
    log('extinct genera without a dated species', len(genera))

    # Older names that lead to a species or group we show: merged species, former spellings, former genera.
    alt = {}
    for name, a, now, why in zip(taxa.taxon_name, taxa.accepted_no, taxa.accepted_name, taxa.difference):
        if isinstance(why, str) and a == a and name != now and 'not entered' not in why and 'nomen' not in why and 'misspelling' not in why:
            alt.setdefault(int(a), []).append(name)
    for t, (use, name, _) in twice.items():
        alt.setdefault(use, []).extend([name] + alt.pop(t, []))
    living_names = {name: int(a) for name, a, ext in zip(sp.accepted_name, sp.accepted_no, sp.is_extant) if ext == 'extant'}
    living_parent = {int(a): accepted.get(int(p), int(p)) for a, p, ext in zip(sp.accepted_no, sp.parent_no.fillna(0), sp.is_extant) if ext == 'extant'}
    save('fossils', dict(species=species, genera=genera, groups=groups, alt=alt, namesakes=namesakes, newer=newer, living={t: (n, living_parent[t]) for n, t in living_names.items()},
                         all_species={n: accepted.get(int(p), int(p)) for n, p in zip(sp.accepted_name, sp.parent_no.fillna(0))}))


if __name__ == '__main__':
    main()
