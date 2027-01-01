"""The single fossil finds of the Paleobiology Database, with its mistakes corrected by hand.

The database links a find to a species by the name that a study used. But many names were given twice, because genera such as Pecten and
Nucula once held hundreds of species that are in other genera now. So the clam Palaeolima simplex seems to have lived for 300 million years:
it was called Pecten simplex once, and so was a much younger clam. Such finds are in curated/finds_left_out.csv.

Some sites have a wrong age (curated/site_ages.csv), and so have a few units of time (curated/time_units.csv).
"""
import pandas as pd

from common import curated, raw

NEEDED = ['occurrence_no', 'collection_no', 'reference_no', 'early_interval', 'late_interval', 'max_ma', 'min_ma']


def correct(finds, left_out, sites, units):
    """Give finds the right ages, and mark what is not used in two new columns: wrong, and changed (another age, or not used)."""
    finds = finds.reset_index(drop=True)
    before = finds[['max_ma', 'min_ma']].copy()
    for r in units:
        older, younger = float(r['older']), float(r['younger'])
        first, last = finds.early_interval == r['unit'], finds.late_interval.fillna(finds.early_interval) == r['unit']
        if not (first | last).any():
            raise SystemExit(f"time_units.csv: no find from this time: {r['unit']}")
        finds.loc[first, 'max_ma'] = older
        finds.loc[last, 'min_ma'] = younger
    finds['wrong'] = False
    for r in sites:
        here = finds.collection_no.isin([int(n) for n in r['sites'].split()])
        if r['study']:
            here &= finds.reference_no == int(r['study'])
        if not here.any():
            raise SystemExit(f"site_ages.csv: no find at this site: {r['name']}")
        if r['older']:
            finds.loc[here, ['max_ma', 'min_ma']] = float(r['older']), float(r['younger'])
        else:
            finds.loc[here, 'wrong'] = True
    numbers = {int(n): r for r in left_out for n in r['finds'].split()}
    if missing := set(numbers) - set(finds.occurrence_no[finds.occurrence_no.isin(numbers)]):
        raise SystemExit(f'finds_left_out.csv: no such find: {sorted(missing)}')
    finds.loc[finds.occurrence_no.isin(numbers), 'wrong'] = True
    finds['changed'] = finds.wrong | (finds[['max_ma', 'min_ma']] != before).any(axis=1) & before.notna().all(axis=1)
    return finds


def read_finds(*columns, wrong=False):
    """Some columns of the list of finds. With wrong=True also those that are left out, marked in the column of that name."""
    finds = pd.read_csv(raw('pbdb_occs.csv'), usecols=sorted({*columns, *NEEDED}), low_memory=False,
                        dtype={c: str for c in ('primary_reso', 'species_reso', 'early_interval', 'late_interval')})
    finds = correct(finds, curated('finds_left_out.csv'), curated('site_ages.csv'), curated('time_units.csv'))
    return finds[[*columns, 'wrong', 'changed']] if wrong else finds.loc[~finds.wrong, [*columns, 'changed']]
