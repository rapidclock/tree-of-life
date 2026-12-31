"""Step 3. A date for each branching point: published dates first, then dates calculated by Duke et al. 2026.

Published dates come from the dated trees that researchers gave to Open Tree. The date shown is the median of the
studies that dated the point, with the lowest and highest study and the list of studies kept next to it.
"""
import json
import statistics

from common import curated, load, log, raw, save

TIMETREE_2015 = 'ot_409'


def study_ages():
    """label -> {study: age}. Studies in curated/date_studies_left_out.csv are skipped."""
    skip = {r['study'] for r in curated('date_studies_left_out.csv')}
    with open(raw('node_ages.json'), encoding='utf8') as f:
        cache = json.load(f)['node_ages']
    out, copies = {}, 0
    for label, rows in cache.items():
        ages = {}
        for r in rows:
            study = r['source_id'].split('@')[0]
            if study not in skip and r['age'] and float(r['age']) > 0:
                ages.setdefault(study, []).append(float(r['age']))
        ages = {s: statistics.median(a) for s, a in ages.items()}
        # Some papers reuse another paper's dated tree. The same age twice is one result, not two: keep the older paper.
        for s in sorted(ages, key=study_year, reverse=True):
            if any(t != s and abs(ages[t] - ages[s]) <= 0.001 * ages[s] for t in ages):
                del ages[s]
                copies += 1
        if ages:
            out[label] = ages
    log('points with a published date', len(out), 'repeated ages ignored', copies)
    return out


_years = {}


def study_year(study):
    if not _years:
        with open(raw('studies.json'), encoding='utf8') as f:
            _years.update({s: x.get('studyYear') or 9999 for s, x in json.load(f).items()})
    return _years.get(study, 9999), study


def raw_medians():
    """label -> (median of everything, median without TimeTree 2015, median without any left-out study).

    The study by Duke et al. used all of them, so this tells which of its dates lean on something we leave out."""
    skip = {r['study'] for r in curated('date_studies_left_out.csv')}
    with open(raw('node_ages.json'), encoding='utf8') as f:
        cache = json.load(f)['node_ages']
    out = {}
    for label, rows in cache.items():
        a = [(r['source_id'].split('@')[0], float(r['age'])) for r in rows if r['age'] and float(r['age']) > 1e-6]
        if a:
            mid = lambda x: statistics.median(x) if x else None
            out[label] = (mid([y for _, y in a]), mid([y for s, y in a if s != TIMETREE_2015]), mid([y for s, y in a if s not in skip]))
    return out


def main():
    living = load('living')
    here = set(living['label'])
    ages = {k: v for k, v in study_ages().items() if k in here}
    published = {k: (statistics.median(v.values()), min(v.values()), max(v.values()), sorted(v)) for k, v in ages.items()}
    log('of them in the living tree', len(published), 'with two or more studies', sum(1 for v in published.values() if len(v[3]) > 1))
    save('published', published)


if __name__ == '__main__':
    main()
