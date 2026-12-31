"""Step 0. Download the sources into .cache/raw (about 2 GB, 6 GB unpacked). Files that are already there are kept.

Two files cannot be fetched by this script:
- grin/: GRIN Taxonomy, exported as ColDP from https://www.checklistbank.org (doi 10.48580/d4fm). Unpack it into that folder.
- duke_tree.tre: equal_splits_median_tree.tre from https://doi.org/10.5281/zenodo.19049120.

Open Tree, the Catalogue of Life and GRIN are fixed releases. The Paleobiology Database, NCBI and Wikidata change every
day, so a new download can shift a few counts.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

from common import RAW, log

AGENT = {'User-Agent': 'tree-data-build/1.0'}
FILES = {
    'opentree.tgz': 'https://files.opentreeoflife.org/synthesis/opentree16.1/opentree16.1_tree.tgz',
    'ott.tgz': 'https://files.opentreeoflife.org/ott/ott3.7.3/ott3.7.3.tgz',
    'ncbi.tgz': 'https://ftp.ncbi.nlm.nih.gov/pub/taxonomy/taxdump.tar.gz',
    'pbdb_taxa.csv': 'https://paleobiodb.org/data1.2/taxa/list.csv?all_records&show=attr,app,parent,class',
    'pbdb_occs.csv': 'https://paleobiodb.org/data1.2/occs/list.csv?all_records&show=ident',
    'col.zip': 'https://download.checklistbank.org/col/latest_coldp.zip',
    'node_ages.json': 'https://raw.githubusercontent.com/jdduke24/dated-complete-tree/main/date_cache/node_ages.json',
}
COL_RELEASE = '10.48580/dgzzv'       # Catalogue of Life 2026, base release
PREFIX = '''PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX schema: <http://schema.org/> '''
ARTICLE = '?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . ?i wikibase:sitelinks ?links'
WIKIDATA = {
    'enwiki_ott.csv': f'SELECT ?ott ?i ?title ?links WHERE {{ ?i wdt:P9157 ?ott . {ARTICLE} }}',
    'pbdb.csv': f'SELECT ?pbdb ?i ?title ?links WHERE {{ ?i wdt:P10907 ?pbdb . {ARTICLE} }}',
    'fossilwiki.csv': f'SELECT ?i ?name ?title ?links WHERE {{ ?i wdt:P31 wd:Q23038290 ; wdt:P225 ?name . {ARTICLE} }}',
    'fossil.csv': 'SELECT ?i ?name ?ott WHERE { ?i wdt:P31 wd:Q23038290 ; wdt:P225 ?name . OPTIONAL { ?i wdt:P9157 ?ott } }',
    'p1843.csv': 'SELECT ?ott ?n WHERE { ?i wdt:P9157 ?ott . ?i wdt:P1843 ?n . FILTER(LANG(?n)="en") }',
    'iucn.csv': 'SELECT ?name ?ott ?st WHERE { ?i wdt:P141 ?st ; wdt:P225 ?name . OPTIONAL { ?i wdt:P9157 ?ott } }',
}


def get(url, path, headers=AGENT, tries=8):
    """Downloads to a temporary name first, so that a broken download never looks finished."""
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for k in range(tries):
        wait = 20
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=600) as r, open(path + '.part', 'wb') as f:
                shutil.copyfileobj(r, f, 1 << 20)
            os.rename(path + '.part', path)
            log(os.path.relpath(path, RAW), os.path.getsize(path))
            return
        except urllib.error.HTTPError as e:
            said = re.search(r'retry in (\d+)s', e.read().decode(errors='replace'))
            wait = int(said[1]) + 3 if said else 30
            log(path, e, f'waiting {wait} s')
        except OSError as e:
            log(path, e)
        time.sleep(wait)
    sys.exit(f'Could not download {url}')


def studies():
    """Which paper is behind each dated study, from Open Tree."""
    path = os.path.join(RAW, 'studies.json')
    if os.path.exists(path):
        return
    with open(os.path.join(RAW, 'node_ages.json'), encoding='utf8') as f:
        used = {r['source_id'].split('@')[0] for rows in json.load(f)['node_ages'].values() for r in rows}
    ask = urllib.request.Request('https://api.opentreeoflife.org/v3/studies/find_studies', b'{"verbose": true}', {**AGENT, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(ask, timeout=600) as r:
        every = [{k.removeprefix('ot:'): v for k, v in x.items()} for x in json.load(r)['matched_studies']]
    with open(path, 'w', encoding='utf8') as f:
        json.dump({x['studyId']: x for x in every if x['studyId'] in used}, f, ensure_ascii=False)
    log('studies.json', len(used))


def unpack(archive, folder, inside):
    """Unpacks into its own folder. inside: the folder in the archive that holds the files."""
    target = os.path.join(RAW, folder)
    if os.path.isdir(target):
        return
    temporary = target + '.part'
    shutil.rmtree(temporary, ignore_errors=True)
    os.makedirs(temporary)
    subprocess.run(['tar', '-xzf', os.path.join(RAW, archive), '-C', temporary], check=True)
    os.rename(os.path.join(temporary, inside) if inside else temporary, target)
    shutil.rmtree(temporary, ignore_errors=True)


def main():
    for name, url in FILES.items():
        get(url, os.path.join(RAW, name))
    studies()
    unpack('opentree.tgz', 'opentree', 'opentree16.1_tree')
    unpack('ott.tgz', 'ott', 'ott3.7.3')
    unpack('ncbi.tgz', 'ncbi', '')
    with zipfile.ZipFile(os.path.join(RAW, 'col.zip')) as z:
        if COL_RELEASE not in z.read('metadata.yaml').decode():
            log(f'NOTE: this Catalogue of Life is not release {COL_RELEASE}, so results will differ from the published files')
    for name, query in WIKIDATA.items():          # QLever answers large Wikidata questions that the main service cannot
        url = 'https://qlever.dev/api/wikidata?' + urllib.parse.urlencode({'query': PREFIX + query})
        get(url, os.path.join(RAW, 'wikidata', name), {**AGENT, 'Accept': 'text/csv'})
    for name in ('duke_tree.tre', 'grin/VernacularName.tsv'):
        if not os.path.exists(os.path.join(RAW, name)):
            log(f'STILL MISSING: {name}. See the top of this file.')


if __name__ == '__main__':
    main()
