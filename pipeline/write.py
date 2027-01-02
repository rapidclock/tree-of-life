"""Step 10. Write what the website loads: tree files, search files, meta.json and sources.json. See DATA.md for the format."""
import bisect
import collections
import gzip
import hashlib
import heapq
import json
import os
import re
import shutil
import struct
import unicodedata

from citations import study_list
import match
from common import OUT, RANK_NO, RANKS, SCALE, SMALL, curated, load, log, ott, placed_by_studies
from layout import EXTINCT, SAMPLE_, stored
from place import only_a_part
from settle import CALCULATED, HAND, PUBLISHED

FIRST, CAP, SEARCH_CAP = 9000, 4000, 5000       # points in the first file, points in the others, words in a search file
NEARLY = .8                                     # a group counts as nearly one branch if 80% of it is there, and 80% of what is there belongs to it
UNIT = 10000                                    # ages are whole numbers of 100 years

# Colors of large groups, from the approved design. A point has the color of the nearest group above it in this list.
TINT = {
    'Bacteria': '#4fd8cb', 'Archaea': '#ff9c78', 'Eukaryota': '#dcd6ff', 'Chloroplastida': '#7fe06a', 'Polypodiopsida': '#57d8a0',
    'Bryophyta': '#5fd58c', 'Acrogymnospermae': '#5fcf8a', 'Rhodophyta': '#ff7f8e', 'SAR': '#c8a6ff', 'Fungi': '#ff86b4',
    'Basidiomycota': '#ff9fa8', 'Ascomycota': '#ff86c4', 'Metazoa': '#ffd078', 'Protostomia': '#ffc25a', 
    'Araneae': '#ff9e6a', 'Chelicerata': '#ff9e6a', 'Myriapoda': '#ffb27a', 'Malacostraca': '#ffa08a', 'Lepidoptera': '#ffd86b',
    'Diptera': '#f2b84a', 'Coleoptera': '#ffae4a', 'Hymenoptera': '#ffcf4a', 'Hemiptera': '#e8c46a', 'Orthoptera': '#d8d06a',
    'Mollusca': '#ff8e5e', 'Annelida': '#ff9a86', 'Platyhelminthes': '#ff9a9a', 'Nematoda': '#f0a884', 'Cnidaria': '#ff9fd0',
    'Porifera': '#ffb8a0', 'Deuterostomia': '#a9d2ff', 'Echinodermata': '#b9a9ff', 'Actinopterygii': '#79bcff',
    'Elasmobranchii': '#8fb4ff', 'Amphibia': '#4fe0ac', 'Sauria': '#5fe6d2', 'Aves': '#9fc4ff', 'Mammalia': '#ffc592',
    'Felidae': '#ffb054', 'Primates': '#ffdcb8'}

DATA = [
    dict(name='Open Tree of Life, synthetic tree 16.1 and taxonomy 3.7.3', use='living species and how they are related', license='CC0', url='https://opentreeoflife.github.io'),
    dict(name='The Paleobiology Database', use='extinct species, their classification and fossil records', license='CC BY 4.0', url='https://paleobiodb.org'),
    dict(name='Duke, McTavish, Sánchez Reyes and others, collected published dates', use='published dates of splits', license='BSD 3-Clause', url='https://github.com/jdduke24/dated-complete-tree'),
    dict(name='Open Tree of Life, trees that the authors of studies shared', use='more published dates of splits. Each study is named where its date is shown, and in the list below', license='', url='https://tree.opentreeoflife.org/curator'),
    dict(name='Duke and others 2026, preprint and data', use='calculated dates of splits', license='CC BY 4.0', url='https://doi.org/10.64898/2026.03.05.709771'),
    dict(name='Bánki, Roskov, Hernández Robles and others (2026), Catalogue of Life (2026 Base), Catalogue of Life Foundation, Amsterdam',
         use='living species that the tree of relationships does not have, and their groups; which species are accepted, living or extinct; common names', license='CC BY 4.0', url='https://doi.org/10.48580/dgzzv'),
    dict(name='The same, extended release (Version 2026)', use='other names of species, so that none is here twice', license='CC BY 4.0', url='https://doi.org/10.48580/dh22g'),
    dict(name='GBIF Secretariat (2023), GBIF Backbone Taxonomy', use='a second opinion on these names, who gave them, and the families of some genera', license='CC BY 4.0', url='https://doi.org/10.48580/d477p'),
    dict(name='NCBI Taxonomy', use='common names, older names of species, and species that are known by their DNA', license='public domain', url='https://www.ncbi.nlm.nih.gov/taxonomy'),
    dict(name='Index Fungorum (1 January 2027)', use='who named some fungi, and which of their names is in use now', license='', url='https://www.indexfungorum.org'),
    dict(name='Govaerts, Royal Botanic Gardens, Kew, World Checklist of Vascular Plants, version 16', use='who named some plants, and which of their names is accepted', license='CC BY 3.0', url='https://doi.org/10.34885/egs6-cp24'),
    dict(name='WoRMS Editorial Board (2027), World Register of Marine Species', use='who named some organisms of the sea, and which of them are alive', license='CC BY 4.0', url='https://doi.org/10.14284/170'),
    dict(name='International Union for Conservation of Nature (2026), The IUCN Red List of Threatened Species, version 2026-1', use='which species are alive, and which have died out since the year 1500',
         license='CC BY 4.0', url='https://doi.org/10.48580/d4775'),
    dict(name='GBIF, records of organisms (1 January 2027)', use='signs of life of about 400 species that other lists call extinct, or do not say anything about, and about 180 names that only fossils have', license='', url='https://www.gbif.org'),
    dict(name='Brummer and Kučera (2022), Taxonomic review of living planktonic foraminifera', use='which of these tiny shells are of living species', license='CC BY 4.0',
         url='https://doi.org/10.5194/jm-41-29-2022'),
    dict(name='Wikidata and titles of English Wikipedia', use='common names, how well known a species is, extinct or living', license='CC0', url='https://www.wikidata.org'),
    dict(name='USDA, ARS, National Germplasm Resources Laboratory (2026), GRIN Taxonomy', use='common names of plants', license='', url='https://doi.org/10.48580/d4fm'),
]


def varint(out, x):
    while x > 127:
        out.append(x & 127 | 128)
        x >>= 7
    out.append(x)


def pack(parts):
    parts = [p.encode() if isinstance(p, str) else bytes(p) for p in parts]
    return gzip.compress(struct.pack(f'<{len(parts)}I', *map(len, parts)) + b''.join(parts), 9, mtime=0)


def century(age):
    return round(age * UNIT)


def told(age, says, margins, number):
    """What part 9 of a tree file has about a split with published dates, see DATA.md. age: the one that the map draws, or None. says: study -> age.
    margins: study -> its own range, for the few that we have. number: study -> its place in sources.json. The oldest date comes first."""
    drawn = max(1, century(age)) if age else 0
    out = [drawn, len(says)]
    for s in sorted(says, key=lambda s: (-says[s], s)):
        own, margin = max(1, century(says[s])), margins.get(s)
        out.append(number[s] * 4 + (3 if own == drawn else 2) if margin else number[s] * 4 + (own != drawn))
        out += [own] * (own != drawn) + [century(x) for x in margin or ()]
    return tuple(out)


class Labels:
    """Names of a thing from either source, as the website shows them."""

    def __init__(self):
        from layout import OTHER_RANK
        self.other_rank = OTHER_RANK
        self.tax, self.fossils, self.names = load('taxonomy'), load('fossils'), load('names')
        living = load('living')
        self.older, self.same = living['also'], living['same']
        for r in curated('same_species.csv'):
            self.older.setdefault(r['in_tree'], []).append(r['fossil'])
        self.not_its = {int(r['id']): set(r['not_its_name'].split('; ')) for r in curated('former_names_of_another.csv')}
        for o, name in load('graft')['renamed'].items():      # extinct species go by the name the fossil database uses now
            before = self.tax[o][0]
            self.older[name] = [before] + self.older.get(before, [])
            self.tax[o] = (name,) + self.tax[o][1:]

    def of(self, s):
        """(scientific name, rank number)"""
        if s[0] == 'ott':
            name, rank = self.tax[s[1]][:2]
        elif s[1] in self.fossils['groups']:
            name, rank = self.fossils['groups'][s[1]][:2]
        else:
            name, rank = self.fossils['species'][s[1]][0], 'species'
        return name, RANK_NO.get(self.other_rank.get(rank, rank), 0)

    def common(self, s):
        return self.names['common'].get(s, [])

    def aliases(self, s):
        name = self.of(s)[0]
        out = (self.older.get(name, []) if s[0] == 'ott' else []) + self.names['alias'].get(s, [])
        return [a for a in dict.fromkeys(out) if a != name and not (s[0] == 'ott' and a in self.not_its.get(s[1], ()))][:12]

    def page(self, s):
        """Title of the English Wikipedia page: '=' the scientific name, '~' the first common name, '' none."""
        t = self.names['title'].get(s, '')
        if t == self.of(s)[0]:
            return '='
        return '~' if t and [t] == self.common(s)[:1] else t


def named_elsewhere(L, P, labels):
    """Split groups that have a point of their own after all, further up or down the same line. Among living things all that is left
    of the dinosaurs is birds, but with the fossils in place "Dinosauria" is a point far above them."""
    parent, tips, at = P['parent'], L['tips'], collections.defaultdict(list)
    for v, s in enumerate(L['shown']):
        for q in ([s] if s else []) + L['others'].get(v, []):
            at[labels.of(q)[0]].append(v)

    def above(a, b):
        while b > 0 and b != a:
            b = parent[b]
        return a == b
    out = set()
    for o, (name, _, meet, main, inside, pure, _) in load('split_groups').items():
        v = P['where'].get(main if inside >= .5 and pure >= .8 else meet)
        if v is not None and any(above(w, v) or tips[w] * 2 > tips[v] and above(v, w) for w in at.get(name, ())):
            out.add(o)
    log('split groups that have a point of their own', len(out))
    return out


def write_tree(L, P, labels, dates, elsewhere):
    kids, tips, size, dead, number, shown = L['kids'], L['tips'], L['size'], L['dead'], L['number'], L['shown']
    folder = os.path.join(OUT, 'tree')
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)

    def grow(r, cap, most):
        """Points below r, the biggest groups opened first. Returns them in reading order, and the set of opened points."""
        opened, count = {r}, len(kids[r])
        heap = [(-tips[c], number[c], c) for c in kids[r] if kids[c]]
        heapq.heapify(heap)
        while heap:
            v = heapq.heappop(heap)[2]
            if len(kids[v]) > most or count + len(kids[v]) > cap:
                if count > cap * .98:
                    break
                continue
            opened.add(v)
            count += len(kids[v])
            for c in kids[v]:
                if kids[c]:
                    heapq.heappush(heap, (-tips[c], number[c], c))
        out, queue = [], [r]
        for v in queue:
            if v in opened:
                queue += kids[v]
                out += kids[v]
        return out, opened

    # Groups that are not quite one branch, such as the daisy family: name them on the branch with nearly all of them.
    nearly = collections.defaultdict(list)
    for o, (name, rank, _, main, inside, pure, total) in sorted(load('split_groups').items(), key=lambda x: -x[1][6]):
        v = P['where'].get(main)
        if v is None or o in elsewhere or not kids[v] or total < 2 or min(inside, pure) < NEARLY or rank in SMALL - {'genus', 'subgenus'} or rank == 'no rank':
            continue
        if name not in [labels.of(q)[0] for q in ([shown[v]] if shown[v] else []) + L['others'].get(v, [])]:
            common = labels.common(('ott', o))
            nearly[v].append(f"{name}|{RANK_NO.get(labels.other_rank.get(rank, rank), 0)}|{common[0] if common else ''}|{inside * 100:.0f}|{pure * 100:.0f}")
    log('groups that are nearly one branch', sum(map(len, nearly.values())), 'on points without a name', sum(1 for v in nearly if not shown[v]))

    todo, at = [], {}

    def plan(points, opened):
        """Groups that were not opened go to files of their own: large ones alone, small ones together."""
        rest, now, total = sorted((c for c in points if kids[c] and c not in opened), key=lambda c: number[c]), [], 0
        for c in rest:
            if size[c] - 1 > CAP:
                todo.append(('big', [c]))
                continue
            if total + size[c] - 1 > CAP and now:
                todo.append(('small', now))
                now, total = [], 0
            now.append(c)
            total += size[c] - 1
        if now:
            todo.append(('small', now))

    first = grow(0, FIRST, 700)
    files = [[(0,) + first]]
    plan(*first)
    for how, roots in todo:                         # todo grows while it is read
        blocks = []
        for c in roots:
            at[c] = (len(files), len(blocks))
            if how == 'big':
                points, opened = grow(c, max(CAP, len(kids[c])), 700 if len(kids[c]) < 3000 else 60)
                plan(points, opened)
            else:
                points, queue, opened = [], [c], set()
                for v in queue:
                    if kids[v]:
                        opened.add(v)
                        queue += kids[v]
                        points += kids[v]
            blocks.append((c, points, opened))
        files.append(blocks)
    log('tree files', len(files))

    written, total, digest = 1, 0, hashlib.sha256()
    for f, blocks in enumerate(files):
        head, count, state, flags, ranks, fame, stubs, places, ages, spans, ids = (bytearray() for _ in range(11))
        text = []
        varint(head, len(blocks))
        for r, points, opened in blocks:
            varint(head, len(kids[r]))
            varint(head, len(points))
            for v in points:
                written += 1
                k, s, d, life = kids[v], shown[v], dates[v], L['span'][v]
                stub = bool(k) and v not in opened
                varint(count, 0 if stub else len(k))
                state.append(stub | (d[0] if d else 0) << 1 | P['uncertain'][v] << 3 | P['line'][v] << 5 | bool(s or v in nearly) << 6 | bool(life) << 7)
                flags.append(L['flags'][v])
                if stub:
                    for x in (tips[v], size[v], dead[v], *at[v]):
                        varint(stubs, x)
                if k:
                    places += struct.pack('<H', stored(L['pos'][v]))
                if d:
                    for x in d[1:]:
                        varint(ages, x)
                if life:
                    old, old2, young2, young = map(century, life[:4])
                    for x in (young, young2 - young, old2 - young, old - old2, life[4]):
                        varint(spans, x)
                if s or v in nearly:
                    name, rank = labels.of(s) if s else ('', 0)
                    ranks.append(rank)
                    fame.append(min(255, L['fame'][v]))
                    varint(ids, s[1] if s else 0)
                    more = []
                    for o in L['others'].get(v, ()):
                        n, q = labels.of(o)
                        more.append(f'{n}|{q}' + (f'|{labels.common(o)[0]}' if labels.common(o) else ''))
                    own = [';'.join(labels.common(s)), ';'.join(more), ';'.join(labels.aliases(s)), labels.page(s)] if s else [''] * 4
                    text.append('\t'.join([name, *own, ';'.join(nearly.get(v, ()))]).rstrip('\t'))
        data = pack([head, count, state, flags, ranks, fame, stubs, places, ages, spans, ids, '\n'.join(text)])
        digest.update(data)
        total += len(data)
        with open(os.path.join(folder, f'{f}.bin'), 'wb') as out:
            out.write(data)
    assert written == size[0], (written, size[0])
    log('points written', written, 'MB', round(total / 1e6, 1))
    return len(files), total, digest


STOP = {'subsp', 'var', 'sp', 'cf', 'aff', 'f', 'ssp', 'of', 'the', 'and', 'x', 'strain', 'str', 'bv', 'serovar', 'family', 'relatives'}
LOOSE, DEAD, SAMPLE, FOSSILS = 1, 2, 4, 32           # FOSSILS: see APART in layout.py


def words(text):
    text = ''.join(c for c in unicodedata.normalize('NFKD', text.lower()) if not unicodedata.combining(c))
    return re.findall(r'[a-z0-9]+', text.replace("'", '').replace('’', ''))


def astray(g):
    """Groups of the fossil database whose name would lead to a small part of them: Botaurinae, the bitterns, to the tiger herons. place.py keeps these
    names off the map, and the search does not know them either."""
    use = {int(r['id']): r['use'] for r in curated('group_names.csv')}
    part = only_a_part(match.Groups(load('fossils')['groups']), load('match')['found'], g['spot'], load('living')['parent'])
    return {t for t in part | use.keys() if use.get(t, 'no') == 'no'}


def search_entries(L, P, labels, elsewhere):
    """(scientific name, common names, other names, rank, fame, number of the point, flags)"""
    out, have = [], set()
    links, apart = labels.names['links'], load('apart')
    for v, s in enumerate(L['shown']):
        if not s:
            continue
        flag = (DEAD if L['flags'][v] & EXTINCT else 0) | (SAMPLE if L['flags'][v] & SAMPLE_ else 0)
        for q in [s] + L['others'].get(v, []):
            name, rank = labels.of(q)
            have.add(name)
            out.append((name, labels.common(q), labels.aliases(q), rank, min(255, links.get(q, 0)), L['number'][v], flag | (FOSSILS if q[0] == 'pbdb' and q[1] in apart else 0)))
    # Groups that are not one branch in Open Tree, such as Escherichia coli: the branch with most of their members.
    for o, (name, rank, meet, main, inside, pure, _) in load('split_groups').items():
        if inside == 0 and pure == 0 or o in elsewhere:
            continue
        v = P['where'].get(main if inside >= .5 and pure >= .8 else meet)
        if v is None:
            continue
        have.add(name)
        out.append((name, labels.common(('ott', o)), [a for a in labels.older.get(name, []) if a != name][:12], RANK_NO.get(labels.other_rank.get(rank, rank), 0),
                    min(255, links.get(('ott', o), 0)), L['number'][v], LOOSE))
    # Groups of the fossil database whose members are all here, but that have no point of their own.
    g = load('graft')
    wrong = astray(g)
    for t, weight in g['weight'].items():
        name = labels.of(('pbdb', t))[0]
        if weight and name not in have and t in g['spot'] and t not in wrong:
            q = ('pbdb', t)
            out.append((name, labels.common(q), labels.aliases(q), labels.of(q)[1], min(255, links.get(q, 0)), L['number'][P['where'][g['spot'][t]]], LOOSE))
    return out


def write_search(entries):
    folder = os.path.join(OUT, 'search')
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    found = sorted({(w, i) for i, e in enumerate(entries) for w in words(' '.join([e[0], *e[1], *e[2]])) if len(w) > 1 and w not in STOP and not w.isdigit()})
    word = [w for w, _ in found]
    log('search entries', len(entries), 'words', len(found))
    whole, tops = [], []

    def best(a, z):
        return sorted({found[k][1] for k in range(a, z)}, key=lambda i: (entries[i][6] & SAMPLE, -entries[i][4], i))[:120]

    def split(start, a, z):
        """Names with a word that begins with `start`. Too many for one file: split by the next letter, and keep the best known."""
        if z - a <= SEARCH_CAP or len(start) > 14:
            whole.append((start, [i for _, i in found[a:z]]))
            return
        exact = bisect.bisect_right(word, start, a, z)
        tops.append((start, list(dict.fromkeys(best(a, exact) + best(a, z)))))
        if exact > a:
            whole.append((start + '$', [i for _, i in found[a:exact]]))
        while exact < z:
            begin = word[exact][:len(start) + 1]
            end = bisect.bisect_left(word, begin + '\x7f', exact, z)
            split(begin, exact, end)
            exact = end

    a = 0
    while a < len(word):
        z = bisect.bisect_left(word, word[a][0] + '\x7f', a)
        split(word[a][0], a, z)
        a = z

    index, files, total = {}, 0, 0

    def flush(groups, mark):
        nonlocal files, total
        head, ids, ranks, fame, flags, text = bytearray(), bytearray(), bytearray(), bytearray(), bytearray(), []
        varint(head, len(groups))
        for j, (start, members) in enumerate(groups):
            index[start + mark] = [files, j]
            members = sorted(set(members), key=lambda i: (entries[i][0], entries[i][5]))
            varint(head, len(members))
            last = 0
            for i in members:
                name, common, other, rank, f, number, flag = entries[i]
                step, last = number - last, number
                varint(ids, step * 2 if step >= 0 else -step * 2 - 1)
                ranks.append(rank)
                fame.append(f)
                flags.append(flag)
                text.append('\t'.join([name, ';'.join(common), ';'.join(other)]).rstrip('\t'))
        data = pack([head, ids, ranks, fame, flags, '\n'.join(text)])
        with open(os.path.join(folder, f'{files}.bin'), 'wb') as out:
            out.write(data)
        files += 1
        total += len(data)

    for groups, mark in ((tops, '^'), (whole, '')):
        now, count = [], 0
        for start, members in groups:
            if now and count + len(members) > SEARCH_CAP:
                flush(now, mark)
                now, count = [], 0
            now.append((start, members))
            count += len(members)
        if now:
            flush(now, mark)
    with open(os.path.join(OUT, 'search.json'), 'w') as f:
        json.dump(index, f, separators=(',', ':'))
    log('search files', files, 'MB', round(total / 1e6, 1))
    return files, total


def main():
    L, P, S, labels = load('layout'), load('placed'), load('settled'), Labels()
    published, living = load('published'), load('living')['label']
    os.makedirs(OUT, exist_ok=True)
    n = len(L['kids'])

    # Dates, with the studies behind them. The studies with the most dates get the lowest numbers.
    keys, dates, count, unfit, says = [], [None] * n, collections.Counter(), set(S['unfit']), {}
    for v in range(n):
        d, at = P['date'][v], P['living'][v]
        if L['kids'][v] and (d and d[1] == PUBLISHED or at in unfit):
            says[v] = published[living[at]]
            count['unfit'] += at in unfit
    often = collections.Counter(s for _, ages, _ in says.values() for s in ages)
    studies = study_list(sorted(often, key=lambda s: (-often[s], s)))
    number = {s: i for i, (_, _, _, s, _) in enumerate(studies)}
    for v in range(n):
        d = P['date'][v]
        if v in says:
            _, ages, margins = says[v]
            dates[v] = (PUBLISHED, *told(d and d[0], ages, margins, number))
        elif d and L['kids'][v]:
            if d[1] == HAND:
                r = S['hand'][P['living'][v]]
                dates[v] = (HAND, century(d[0]), len(keys))
                keys.append([r['what'], float(r['older'] or 0), float(r['younger'] or 0), r['kind'], r['source']])
            else:
                dates[v] = (CALCULATED, century(d[0]))
        if d and L['kids'][v]:
            count[d[1]] += 1
    with open(os.path.join(OUT, 'sources.json'), 'w', encoding='utf8') as f:
        papers = {row['paper']: row['citation'] for row in curated('key_papers.csv')}
        assert all(key[4] in papers for key in keys), 'a paper is missing in key_papers.csv'
        json.dump(dict(data=DATA, studies=studies, key_dates=keys, papers=papers), f, ensure_ascii=False, separators=(',', ':'))

    elsewhere = named_elsewhere(L, P, labels)
    files, size, digest = write_tree(L, P, labels, dates, elsewhere)
    s_files, s_size = write_search(search_entries(L, P, labels, elsewhere))

    find = {}
    for v, s in enumerate(L['shown']):
        for q in ([s] if s else []) + L['others'].get(v, []):
            name = labels.of(q)[0]
            if name in TINT and (name not in find or L['tips'][v] > L['tips'][find[name]]):
                find[name] = v
    assert not set(TINT) - set(find), set(TINT) - set(find)
    is_tip = [not k for k in L['kids']]
    studied = placed_by_studies(labels.same)
    living_tips = [v for v in range(n) if is_tip[v] and not L['flags'][v] & EXTINCT]
    meta = dict(
        version=digest.hexdigest()[:12], points=n, tips=L['tips'][0], extinct=L['dead'][0], splits=n - L['tips'][0],
        dated=dict(key=count[HAND], published=count[PUBLISHED], calculated=count[CALCULATED], unfit=count['unfit']),      # unfit: has published dates, but none fits
        species=sum(1 for v in range(n) if is_tip[v] and labels.of(L['shown'][v])[1] == RANK_NO['species']),
        samples=sum(1 for v in range(n) if is_tip[v] and L['flags'][v] & SAMPLE_),
        uncertain=sum(1 for v in range(n) if P['uncertain'][v]),
        placed=dict(studied=sum(1 for v in living_tips if not P['uncertain'][v] and P['source'][v][0] == 'ott' and P['source'][v][1] in studied),      # living: by studies,
                    unsure=sum(1 for v in living_tips if P['uncertain'][v])),                                                                           # or only their group is known
        root=dict(name='Life', age=century(P['date'][0][0]), size=n, at=L['pos'][0]),
        ranks=RANKS, scale=SCALE, tint={L['number'][v]: TINT[name] for name, v in find.items()},
        files=dict(tree=files, search=s_files, tree_bytes=size, search_bytes=s_size))
    with open(os.path.join(OUT, 'meta.json'), 'w', encoding='utf8') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
    log({k: x for k, x in meta.items() if k not in ('ranks', 'scale', 'tint')}, 'studies', len(studies), 'key dates', len(keys))


if __name__ == '__main__':
    main()
