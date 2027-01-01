"""Step 2. Extinct species from the Paleobiology Database: which ones to show, their group, and when they lived.

How long a species lasted is worked out from its single fossil records, in three steps:
1. Records with an unsure name ("cf.", "aff.", "?") are used only if there are no sure ones.
2. A record whose age window fully contains the window of a better-dated record adds nothing, so it is ignored.
3. In a species with 30 or more records, one or two records (at most 3%) that are older or younger than all the others
   are set aside. If there is also a gap in time between them and the others, 20 records and at most 5% are enough.
   They are nearly always old misidentifications (a 66 million year old megalodon, for one).
"""
import re

import pandas as pd

import status
from common import curated, log, raw, save

UNSURE = {'cf.', 'aff.', '?', '"', 'informal', 'ex gr.', 'sensu lato'}


# Footprints and burrows. The database marks most of them, but not all.
TRACE_GROUPS = {'Ichnofossils', 'Chirotheriidae', 'Rotodactylidae', 'Rhynchosauroidae', 'Batrachopodidae', 'Ignotornidae', 'Ameghinichnidae',
                'Grallatoridae', 'Eubrontidae'}
TRACE_NAME = re.compile(r'ichn(us|ium|ites|ia)$')
NOT_A_TRACE = {'Stenichnus', 'Hyperstenichnus', 'Diichnia'}       # two beetles and a seed fern


def core(windows):
    """Drop every window that fully contains a different, narrower one. windows: {(older, younger): records}"""
    keep = []
    for a, b in sorted(windows, key=lambda w: (w[0] - w[1], -w[0])):
        if not any(a >= c and b <= d for c, d in keep):
            keep.append((a, b))
    return keep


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
    return (max(a for a, b in keep), max(b for a, b in keep), min(a for a, b in keep), min(b for a, b in keep),
            len(records), not sure, x + y)


def main():
    taxa = pd.read_csv(raw('pbdb_taxa.csv'), low_memory=False)
    taxa = taxa.drop_duplicates('taxon_no')
    accepted = {int(t): int(a) for t, a in zip(taxa.taxon_no, taxa.accepted_no) if a == a}
    parent = {int(t): int(p) if p == p else 0 for t, p in zip(taxa.taxon_no, taxa.parent_no)}
    parent = {t: accepted.get(p, p) for t, p in parent.items()}

    occ = pd.read_csv(raw('pbdb_occs.csv'), usecols=['accepted_no', 'accepted_rank', 'max_ma', 'min_ma', 'primary_reso', 'species_reso'],
                      dtype={'primary_reso': str, 'species_reso': str})
    occ = occ.dropna(subset=['accepted_no', 'max_ma', 'min_ma'])
    unsure = occ.primary_reso.isin(UNSURE) | occ.species_reso.isin(UNSURE)
    records = {}
    for t, r, a, b, u in zip(occ.accepted_no.astype(int), occ.accepted_rank, occ.max_ma, occ.min_ma, unsure):
        records.setdefault(parent.get(t, t) if r == 'subspecies' else t, []).append((a, b, u))
    log('fossil records', len(occ), 'for species', len(records))

    judge = status.Judge(status.pbdb_species(taxa))
    sp = taxa[(taxa.accepted_rank == 'species') & (taxa.difference.isna() | taxa.difference.isin(status.GOOD_NAME))]
    sp = sp.assign(own=sp.taxon_no == sp.accepted_no).sort_values('own', ascending=False).drop_duplicates('accepted_no')
    groups = {}
    for t, a, name, rank, p, ext, fl in zip(taxa.taxon_no, taxa.accepted_no, taxa.accepted_name, taxa.accepted_rank, taxa.parent_no, taxa.is_extant, taxa['flags'].fillna('')):
        if t == a and rank not in ('species', 'subspecies'):
            groups[int(t)] = (name, rank if isinstance(rank, str) else 'unranked clade', parent[int(t)], ext, fl)
    # Four groups are listed as their own parent. Use the order they are said to belong to, or the class.
    by_name = {g[0]: t for t, g in groups.items() if g[1] in ('order', 'infraorder', 'class')}
    for t, order, cls in zip(taxa.taxon_no, taxa['order'], taxa['class']):
        if t in groups and groups[t][2] == t:
            name = order if order in by_name else cls
            groups[int(t)] = groups[t][:2] + (by_name[name],) + groups[t][3:]
            log('listed as its own parent:', groups[t][0], 'now in', name)
    # Footprints, burrows and eggs have their own scientific names. They are not organisms, so they are left out.
    egg = {t for t, g in groups.items() if 'oolith' in g[0].lower()}
    trace = {t for t, g in groups.items() if g[0] in TRACE_GROUPS}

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
    seen = {s[1] for s in species.values()}
    for t in list(seen):            # a species may sit in a subgenus
        if t in groups:
            seen.add(groups[t][2])
    genera = {}
    rows = taxa[(taxa.taxon_no == taxa.accepted_no) & (taxa.accepted_rank == 'genus') & (taxa.is_extant == 'extinct') & taxa.firstapp_max_ma.notna()]
    known = {s[0].split(' ')[0] for s in species.values()}
    for t, name, p, fl, a, b, c, d, k in zip(rows.taxon_no.astype(int), rows.accepted_name, rows.parent_no.fillna(0).astype(int), rows['flags'].fillna(''),
                                             rows.firstapp_max_ma, rows.firstapp_min_ma, rows.lastapp_max_ma, rows.lastapp_min_ma, rows.n_occs):
        if t in seen or name in known or is_trace(name, fl, t) or '(' in name or 'oolith' in name.lower() or inside(t, egg):
            continue
        genera[t] = (name, accepted.get(p, p), 'F' in fl, a, b, c, d, int(k), False, 0)
    log('extinct genera without a dated species', len(genera))

    # Older names that lead to a species or group we show: merged species, former spellings, former genera.
    alt = {}
    for name, a, now, why in zip(taxa.taxon_name, taxa.accepted_no, taxa.accepted_name, taxa.difference):
        if isinstance(why, str) and a == a and name != now and 'not entered' not in why and 'nomen' not in why and 'misspelling' not in why:
            alt.setdefault(int(a), []).append(name)
    living_names = {name: int(a) for name, a, ext in zip(sp.accepted_name, sp.accepted_no, sp.is_extant) if ext == 'extant'}
    living_parent = {int(a): accepted.get(int(p), int(p)) for a, p, ext in zip(sp.accepted_no, sp.parent_no.fillna(0), sp.is_extant) if ext == 'extant'}
    save('fossils', dict(species=species, genera=genera, groups=groups, alt=alt, namesakes=namesakes, newer=newer, living={t: (n, living_parent[t]) for n, t in living_names.items()},
                         all_species={n: accepted.get(int(p), int(p)) for n, p in zip(sp.accepted_name, sp.parent_no.fillna(0))}))


if __name__ == '__main__':
    main()
