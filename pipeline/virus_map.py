"""The official list of viruses -> site/data/viruses/map.json: names and groups of all species, and the place of each one on the map.
It does not belong to the build of the tree. Run it for a new release of the list only, see README.md, "Viruses".

virus_layout.mjs finds the places. As long as the groups in the list stay the same, those in map.json are kept.
"""
import csv
import json
import os
import re
import sys

import pandas as pd

from common import OUT, WORK, log, raw

RELEASE = '2025 release (MSL41), March 2026'
LIST, EXAMPLES = ('msl41.xlsx', 'Proposal for Last Change'), ('vmr41.xlsx', 'Exemplar or additional isolate')          # file, and a column of the table in it
GROUPS = 'groups41.csv'                                                            # the numbers of the groups, see virus_groups() in fetch.py
RANKS = ['Kingdom', 'Phylum', 'Subphylum', 'Class', 'Order', 'Suborder']          # between realm and family. map.json has their places in this list
EVERY_RANK = ['Realm', *RANKS, 'Family', 'Subfamily', 'Genus']
# Mistakes in the list: species, what it says, what is right.
GENOMES = {'Tymovirus chayotis': ('ssDNA(+/-)', 'ssRNA(+)')}                      # all others of its genus and family have RNA that a cell reads directly


def table(file, column):
    for sheet in pd.read_excel(raw('viruses', file), sheet_name=None, engine='calamine').values():
        sheet = sheet.rename(columns=lambda title: str(title).strip())
        if column in sheet:
            return sheet.astype(object).where(sheet.notna(), '').to_dict('records')
    sys.exit(f'{file} has no table with the column "{column}"')


def official():
    """Species -> its row in the Master Species List, and `example`: its example virus in the Virus Metadata Resource."""
    species = {r['Species']: r for r in table(*LIST)}
    for rank in ('Subrealm', 'Subkingdom', 'Subclass'):
        if any(r[rank] for r in species.values()):
            sys.exit(f'The list has groups of the rank {rank} now. The map does not know it yet')
    for v in table(*EXAMPLES):
        if v[EXAMPLES[1]] == 'E':
            species[v['Species']]['example'] = v
    return species


def numbers_of(species):
    """Name of a group -> its number at ICTV. No two groups share a name. The numbers do not come from the list itself, so this stops if they do not fit it."""
    with open(raw('viruses', GROUPS), encoding='utf8', newline='') as f:
        rows = list(csv.DictReader(f))
    numbers, names = {r['name']: r['number'] for r in rows}, {r['number']: r['name'] for r in rows}
    wanted = {(rank, r[rank]) for r in species.values() for rank in EVERY_RANK if r[rank]}
    wrong = {name for _, name in wanted ^ {(r['rank'], r['name']) for r in rows}} | {r['name'] for r in rows if f'({r["release"]})' not in RELEASE}
    for r in table(LIST[0], 'Old Name'):          # the list has the numbers of those groups that it gives another name or takes out
        old, new = (r[column].split(';')[-1] for column in ('Old Name', 'New Name'))
        if r['Rank'].split('>')[-1].capitalize() in EVERY_RANK and names.get(r['ICVD_ID'], '') != new:
            wrong.add(old)
    if wrong or len(names) != len(rows) or names.keys() & {r['ICTV_ID'] for r in species.values()}:
        sys.exit(f'{GROUPS} does not fit the list: {len(names):,} numbers for {len(wanted):,} groups, and these are wrong: {", ".join(sorted(wrong)[:20])}. If it is from another release, see README.md, "Viruses"')
    return numbers


def names_in(found):
    """The names of all groups, in the order in which their numbers stand in map.json."""
    for realm, *_, others in found['realms']:
        yield from [realm.strip('?'), *(name for _, name in others)]
    for names, *_ in found['groups']:
        yield from (name for _, name in names)
    for family, *_, others, _ in found['families']:
        yield from [family, *(name for _, name in others)]
    yield from found['subfamilies']
    yield from (genus[0] for genus in found['genera'])


def known(found):
    """Number at ICTV -> name, for all species and groups of a map."""
    species = (line.split('\t') for line in found['species'].split('\n'))
    return {s[6]: s[0] for s in species} | {f'ICTV{number}': name for number, name in zip(found.get('numbers', '').split(), filter(None, names_in(found)))}


def changes(before, now):
    """What is different on the map `now` for people who have saved a virus or a group: those with another name, and those whose number is gone. A group or a species
    keeps its number, unless ICTV splits it, joins it with another, or takes it out."""
    before, now = known(before), known(now)
    return [f'{name} -> {now[i]}' for i, name in before.items() if now.get(i, name) != name], [name for i, name in before.items() if i not in now]


def groups_of(found, order):
    """What the map says about each species: (species, {rank: name of its group})."""
    i = 0
    for name, family, _, _, _, many, sub in found['genera']:
        own, realm, _, _, _, _, up, also, alone = found['families'][family]
        said = {'Genus': name, 'Subfamily' if alone else 'Family': own, 'Realm': found['realms'][realm][0].strip('?')}
        if sub >= 0:
            said['Subfamily'] = found['subfamilies'][sub]
        names = also + found['realms'][realm][5]
        while up >= 0:
            names = names + found['groups'][up][0]
            up = found['groups'][up][1]
        said.update((RANKS[rank], group) for rank, group in names)
        for _ in range(many):
            yield order[i], said
            i += 1


def main():
    species = official()
    numbers = numbers_of(species)
    os.makedirs(WORK, exist_ok=True)
    with open(os.path.join(WORK, 'virus_list.json'), 'w', encoding='utf8') as f:
        json.dump([{k: r[k] for k in ['Species', 'Genus', 'Subfamily', 'Family', *reversed(RANKS), 'Realm']} for r in species.values()], f, ensure_ascii=False)
    target, fresh = os.path.join(OUT, 'viruses', 'map.json'), os.path.join(WORK, 'virus_layout.json')
    with open(fresh if os.path.exists(fresh) else target, encoding='utf8') as f:
        found = json.load(f)
    order = [line.split('\t')[0] for line in found['species'].split('\n')]
    wrong = [s for s, said in groups_of(found, order) if s not in species or any(species[s][rank] != said.get(rank, '') for rank in EVERY_RANK)]
    if wrong or len(order) != len(species):
        sys.exit(f'The groups have changed: {len(species):,} species in the list, {len(order):,} on the map, {len(wrong):,} of them in another group. Run "node virus_layout.mjs", then this script again')

    genomes, origins, lines = [], [], []

    def place(name, names):
        if name not in names:
            names.append(name)
        return str(names.index(name))

    for s in order:
        r, v = species[s], species[s].get('example', {})
        genome = r['Genome'] or v.get('Genome', '')
        if s in GENOMES:
            said, right = GENOMES[s]
            if genome != said:
                log(f'The list does not say {said} for {s} any more. Is the correction still right?')
            genome = right
        first = [str(v.get(column, '')).split(';')[0].strip() for column in ('Virus name(s)', 'Virus name abbreviation(s)')]
        letters = re.findall(r'\b[A-Z]{1,6}_?\d{5,}\b', v.get('Virus GENBANK accession', ''))
        lines.append('\t'.join([s, *first, place(genome, genomes), place(v.get('Host source', ''), origins), ' '.join(letters), r['ICTV_ID']]))
    parts = {k: found[k] for k in ('realms', 'places', 'groups', 'families', 'subfamilies', 'genera')}
    made = dict(release=RELEASE, **parts, numbers=' '.join(numbers[name].removeprefix('ICTV') for name in names_in(found) if name), genomes=genomes, origins=origins, at=found['at'], species='\n'.join(lines))
    with open(target, encoding='utf8') as f:
        renamed, gone = changes(json.load(f), made)
    with open(target, 'w', encoding='utf8') as f:
        json.dump(made, f, ensure_ascii=False, separators=(',', ':'))
    log(f'For those who have saved them: {len(renamed)} viruses and groups have another name now. {", ".join(renamed)}')
    log(f'{len(gone)} were split, joined with another, or taken out. The favorites say so. {", ".join(gone)}')
    log(f'map.json: {len(order):,} species, {len(found["genera"]):,} genera, {sum(1 for f in found["families"] if f[0] and not f[8]):,} families, {len(found["groups"])} larger groups, {len(found["realms"]) - 1} realms, {os.path.getsize(target) // 1000:,} kB')


if __name__ == '__main__':
    main()
