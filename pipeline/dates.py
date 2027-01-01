"""Step 3b. The published dates of each branching point: what every study says, and the middle of them.

The dates come from dated trees that researchers gave to Open Tree: most through the collection of Duke and others (node_ages.json), others through
dated_trees.py. curated/single_dates.csv adds dates that we read in a paper. Which moment the map draws is decided in settle.py.

What we do not use is in three tables. curated/date_studies_left_out.csv has whole studies. curated/dates_left_out.csv has parts of studies, such as one
of two trees or a single date. curated/date_limits.csv says between which ages the dates of a study agree with other studies (see date_limits.py).
"""
import collections
import csv
import gzip
import json
import math
import os
import statistics

import match
from common import SMALL, WORK, curated, load, log, ott, raw, save

TIMETREE_2015 = 'ot_409'
USED, SECOND_TREE, DOUBTFUL, WHOLE_STUDY = range(4)     # what happens to a date. The last three are left out. SECOND_TREE: right too, but we use the study's other tree
PLACES = {'everywhere': (True, False), 'outside genera': (True,), 'inside genera': (False,)}


def outside_genera():
    """Labels of the splits that are not inside a genus."""
    living, tax = load('living'), load('taxonomy')
    label, parent = living['label'], living['parent']
    inside = [False] * len(label)
    for v, name in enumerate(label):
        inside[v] = v > 0 and inside[parent[v]] or bool(ott(name)) and tax[ott(name)][1] in SMALL
    return {name for v, name in enumerate(label) if name and not inside[v]}


def age_limits():
    """(study, outside genera?) -> (from, to): the ages between which we use the dates of the study."""
    return {(r['study'], wide): (float(r['from'] or 0), float(r['to'] or 'inf')) for r in curated('date_limits.csv') for wide in PLACES[r['where']]}


def judge(wide=None, limits=None):
    """Returns a function (label, "study@tree", age) -> USED, SECOND_TREE, DOUBTFUL or WHOLE_STUDY.

    wide: the splits outside genera. limits: see age_limits()."""
    whole = {r['study'] for r in curated('date_studies_left_out.csv')}
    parts = collections.defaultdict(list)
    for r in curated('dates_left_out.csv'):
        parts[r['study']].append(r)
    wide = outside_genera() if wide is None else wide
    limits = age_limits() if limits is None else limits

    def verdict(label, source, age):
        study, _, tree = source.partition('@')
        if study in whole:
            return WHOLE_STUDY
        for r in parts.get(study, ()):
            if r['tree'] in ('', tree) and r['split'] in ('', label):
                return SECOND_TREE if r['second_tree'] else DOUBTFUL
        first, last = limits.get((study, label in wide), (0, math.inf))
        return USED if first <= age < last else DOUBTFUL

    return verdict


def collected():
    """label -> [(study@tree, age)]: everything in the collection of published dates."""
    with open(raw('node_ages.json'), encoding='utf8') as f:
        cache = json.load(f)['node_ages']
    return {label: [(r['source_id'], float(r['age'])) for r in rows if r['age'] and float(r['age']) > 0] for label, rows in cache.items()}


def every_date():
    """The same, with the studies of dated_trees.py."""
    out = collected()
    for label, rows in load('dated_trees').items():
        out[label] = out.get(label, []) + rows
    return out


def same_source():
    """study -> the study that gave it the dates of its older splits."""
    return {r['study']: r['dates_from'] for r in curated('dated_trees.csv') if r['dates_from']}


def same(a, b):
    """Some papers reuse the dated tree of another paper. Ages as alike as this are one result, not two."""
    return abs(a - b) <= .001 * b


def study_ages(dates, verdict):
    """label -> {study: age}, without the dates that are left out."""
    out, copies, source_of = {}, 0, same_source()
    for label, rows in dates.items():
        ages = {}
        for source, age in rows:
            if verdict(label, source, age) == USED:
                ages.setdefault(source.split('@')[0], []).append(age)
        ages = {s: statistics.median(a) for s, a in ages.items()}
        for s in sorted(ages, key=study_year, reverse=True):        # of two copies, keep the older paper
            if source_of.get(s) in ages or any(t != s and same(ages[t], ages[s]) for t in ages):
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


def read_by_hand(living):
    """label -> [(study, age, (youngest, oldest) or None)]: the dates of curated/single_dates.csv. The split is where the lines of the two species meet."""
    tree, species = match.Tree(living['parent']), match.species(living['label'], load('taxonomy'))
    out = collections.defaultdict(list)
    for r in curated('single_dates.csv'):
        label = living['label'][tree.meet(species[r['one']], species[r['other']])]
        out[label].append((r['study'], float(r['age']), (float(r['youngest']), float(r['oldest'])) if r['youngest'] else None))
    return out


def raw_medians():
    """label -> (median of everything, median without TimeTree 2015, median without any date that we leave out as wrong). Only from the collection.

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


def together(ages, by_hand):
    """label -> (middle, {study: age}, {study: (youngest, oldest)}). A date that we read in the paper itself wins over the one from a tree of the same study."""
    out = {}
    for label in dict.fromkeys([*ages, *by_hand]):
        says = ages.get(label, {}) | {study: age for study, age, _ in by_hand.get(label, ())}
        out[label] = statistics.median(says.values()), says, {study: span for study, _, span in by_hand.get(label, ()) if span}
    return out


def organisms(living, tax):
    """Split (its label) -> two living organisms whose lines meet there, by their ids. The files of the website have no labels of splits, and other lists of
    groups than the ones of Open Tree do not know them either.

    An organism goes by the id that the website shows. If a species has a single strain or subspecies here, that is the id of the species, see layout.py."""
    parent, label = living['parent'], living['label']
    one, other, kids = [0] * len(parent), [0] * len(parent), collections.Counter(parent)
    is_species = lambda v: tax.get(ott(label[v]), ('', ''))[1] == 'species'
    for v in range(len(parent) - 1, 0, -1):
        if not kids[v] and v not in living['gone']:
            up = v
            while up and not is_species(up) and kids[parent[up]] == 1:
                up = parent[up]
            one[v] = ott(label[up if up and is_species(up) else v])
        if one[v]:
            p = parent[v]
            one[p], other[p] = one[v], one[p]
    return {label[v]: (one[v], other[v]) for v in range(len(parent)) if other[v]}


def write_table(file, rows, living):
    """Writes ages of splits for timetree.py, which reads the files of the website. rows: (label of the split, age)."""
    meet = organisms(living, load('taxonomy'))
    with gzip.open(os.path.join(WORK, file), 'wt', newline='') as f:
        table = csv.writer(f)
        table.writerow(('one', 'other', 'age_ma'))
        table.writerows((*meet[label], age) for label, age in rows if label in meet)


def main():
    living = load('living')
    here = set(living['label'])
    dates, verdict = every_date(), judge()
    write_table('dates_left_out.csv.gz', doubtful(dates, verdict), living)
    published = together({k: v for k, v in study_ages(dates, verdict).items() if k in here}, read_by_hand(living))
    log('of them in the living tree', len(published), 'with two or more studies', sum(1 for _, says, _ in published.values() if len(says) > 1))
    save('published', published)


if __name__ == '__main__':
    main()
