"""Step 3. A date for each branching point: published dates first, then dates calculated by Duke et al. 2026.

Published dates come from the dated trees that researchers gave to Open Tree. The date shown is the median of the
studies that dated the point, with the lowest and highest study and the list of studies kept next to it.

What we do not use is in two tables: curated/date_studies_left_out.csv has whole studies, and curated/dates_left_out.csv
has parts of studies, such as one of two trees, a single date, or the young dates of a study that is right about old ones.
"""
import collections
import csv
import gzip
import json
import os
import statistics

from common import SMALL, WORK, curated, load, log, ott, raw, save

TIMETREE_2015 = 'ot_409'
USED, SECOND_TREE, DOUBTFUL, WHOLE_STUDY = range(4)     # what happens to a date. The last three are left out. SECOND_TREE: right too, but we use the study's other tree


def outside_genera():
    """Labels of the splits that are not inside a genus."""
    living, tax = load('living'), load('taxonomy')
    label, parent = living['label'], living['parent']
    inside = [False] * len(label)
    for v, name in enumerate(label):
        inside[v] = v > 0 and inside[parent[v]] or bool(ott(name)) and tax[ott(name)][1] in SMALL
    return {name for v, name in enumerate(label) if name and not inside[v]}


def judge(wide=None):
    """Returns a function (label, "study@tree", age) -> USED, SECOND_TREE, DOUBTFUL or WHOLE_STUDY.

    wide: the splits outside genera, where the older dates of some studies stay."""
    whole = {r['study'] for r in curated('date_studies_left_out.csv')}
    parts = collections.defaultdict(list)
    for r in curated('dates_left_out.csv'):
        parts[r['study']].append(r)
    wide = outside_genera() if wide is None else wide

    def verdict(label, source, age):
        study, _, tree = source.partition('@')
        if study in whole:
            return WHOLE_STUDY
        for r in parts.get(study, ()):
            about_this = r['tree'] in ('', tree) and r['split'] in ('', label)
            stays = r['stays_from'] and age >= float(r['stays_from']) and label in wide
            if about_this and not stays:
                return SECOND_TREE if r['second_tree'] else DOUBTFUL
        return USED

    return verdict


def collected():
    """label -> [(study@tree, age)]: everything in the collection of published dates."""
    with open(raw('node_ages.json'), encoding='utf8') as f:
        cache = json.load(f)['node_ages']
    return {label: [(r['source_id'], float(r['age'])) for r in rows if r['age'] and float(r['age']) > 0] for label, rows in cache.items()}


def study_ages(dates, verdict):
    """label -> {study: age}, without the dates that are left out."""
    out, copies = {}, 0
    for label, rows in dates.items():
        ages = {}
        for source, age in rows:
            if verdict(label, source, age) == USED:
                ages.setdefault(source.split('@')[0], []).append(age)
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
    """label -> (median of everything, median without TimeTree 2015, median without any date that we leave out as wrong).

    The study by Duke et al. used all of them, so this tells which of its dates lean on something we leave out. A second tree of a study is not wrong,
    so what leans on it stays."""
    verdict = judge()
    mid = lambda x: statistics.median(x) if x else None
    out = {}
    for label, rows in collected().items():
        a = [(s, y) for s, y in rows if y > 1e-6]
        if a:
            out[label] = (mid([y for _, y in a]), mid([y for s, y in a if s.split('@')[0] != TIMETREE_2015]),
                          mid([y for s, y in a if verdict(label, s, y) in (USED, SECOND_TREE)]))
    return out


def doubtful(dates, verdict):
    """(label, age) of the doubtful dates, unless a study that we use says the same. TimeTree repeats some of them, so timetree.py has to know them."""
    for label, rows in dates.items():
        say = [(verdict(label, source, age), age) for source, age in rows]
        for age in sorted({age for what, age in say if what == DOUBTFUL}):
            if not any(what == USED and abs(age - x) <= .01 * x for what, x in say):
                yield label, age


def main():
    living = load('living')
    here = set(living['label'])
    dates, verdict = collected(), judge()
    with gzip.open(os.path.join(WORK, 'dates_left_out.csv.gz'), 'wt', newline='') as f:
        table = csv.writer(f)
        table.writerow(('open_tree_point', 'age_ma'))
        table.writerows(x for x in doubtful(dates, verdict) if x[0] in here)
    ages = {k: v for k, v in study_ages(dates, verdict).items() if k in here}
    published = {k: (statistics.median(v.values()), min(v.values()), max(v.values()), sorted(v)) for k, v in ages.items()}
    log('of them in the living tree', len(published), 'with two or more studies', sum(1 for v in published.values() if len(v[3]) > 1))
    save('published', published)


if __name__ == '__main__':
    main()
