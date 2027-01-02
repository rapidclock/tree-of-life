"""Step 0. Download the sources into .cache/raw (about 9 GB, 14 GB unpacked). Files that are already there are kept.

`python fetch.py genomes` fetches only what the facts about DNA need. They are worth making again every few months, because NCBI lists new genomes every day:
delete .cache/raw/genomes, .cache/raw/ncbi and .cache/raw/ncbi.tgz, run this, then dna.py.

Two files cannot be fetched by this script:
- grin/: GRIN Taxonomy, exported as ColDP from https://www.checklistbank.org (doi 10.48580/d4fm). Unpack it into that folder.
- duke_tree.tre: equal_splits_median_tree.tre from https://doi.org/10.5281/zenodo.19049120.

Open Tree, the Catalogue of Life, GRIN, the tables of traits and the list of viruses are fixed releases. The Paleobiology Database,
NCBI, Wikidata and Virus-Host DB change all the time, and the World Checklist of Vascular Plants a few times a year, so a new
download can shift a few counts.
"""
import collections
import concurrent.futures
import csv
import functools
import html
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

import lists
import status
from common import RAW, curated, log

AGENT = {'User-Agent': 'tree-data-build/1.0'}
FILES = {
    'opentree.tgz': 'https://files.opentreeoflife.org/synthesis/opentree16.1/opentree16.1_tree.tgz',
    'ott.tgz': 'https://files.opentreeoflife.org/ott/ott3.7.3/ott3.7.3.tgz',
    'ncbi.tgz': 'https://ftp.ncbi.nlm.nih.gov/pub/taxonomy/taxdump.tar.gz',
    'pbdb_taxa.csv': 'https://paleobiodb.org/data1.2/taxa/list.csv?all_records&show=attr,app,parent,class',
    'pbdb_occs.csv': 'https://paleobiodb.org/data1.2/occs/list.csv?all_records&show=ident',
    'col.zip': 'https://download.checklistbank.org/col/monthly/2026-12-04_coldp.zip',
    'col_xr.zip': 'https://download.checklistbank.org/col/monthly/2026-12-18_xr_coldp.zip',
    'gbif_backbone.txt.gz': 'https://hosted-datasets.gbif.org/datasets/backbone/2023-08-28/simple.txt.gz',
    'iucn.zip': 'https://hosted-datasets.gbif.org/datasets/iucn/iucn-2026-1.zip',        # the Red List, version 2026-1
    'node_ages.json': 'https://raw.githubusercontent.com/jdduke24/dated-complete-tree/main/date_cache/node_ages.json',
}
FIGSHARE = 'https://ndownloader.figshare.com/files/'
ARTICLES = 'https://pmc-oa-opendata.s3.amazonaws.com/'                # tables of open-access papers, from PubMed Central
FISHBASE = 'https://huggingface.co/datasets/cboettig/fishbase/resolve/main/data/{}/v25.04/parquet/{}.parquet'
TRAITS = {                           # for the facts of the pages (facts.py)
    'pbdb_ecospace.csv': 'https://paleobiodb.org/data1.2/taxa/list.csv?all_records&show=attr,ecospace,etbasis',
    'wcvp.zip': 'https://sftp.kew.org/pub/data-repositories/WCVP/wcvp.zip',
    'traits/combine_reported.csv': FIGSHARE + '27703263',            # COMBINE, doi 10.1002/ecy.3344
    'traits/BirdFuncDat.txt': FIGSHARE + '5631081',                  # EltonTraits 1.0, doi 10.1890/13-1917.1
    'traits/MamFuncDat.txt': FIGSHARE + '5631084',
    'traits/amniote.zip': FIGSHARE + '8067269',                      # doi 10.1890/15-0846R.1
    'traits/avonet1.xlsx': FIGSHARE + '34480856',                    # AVONET, doi 10.1111/ele.13898
    'traits/repttraits.xlsx': FIGSHARE + '45408133',                 # ReptTraits 1.2, doi 10.1038/s41597-024-03079-5
    'traits/amphibio.zip': FIGSHARE + '8828578',                     # AmphiBIO 1, doi 10.1038/sdata.2017.123
    'traits/leptraits.zip': FIGSHARE + '35290045',                   # LepTraits 1.0, doi 10.1038/s41597-022-01473-5
    'traits/madin_species.csv': FIGSHARE + '26019008',               # traits of bacteria and archaea, doi 10.1038/s41597-020-0497-4
    'traits/anage.zip': 'https://genomics.senescence.info/species/dataset.zip',
    # extinct organisms
    'pbdb_colls.csv': 'https://paleobiodb.org/data1.2/colls/list.csv?all_records&show=loc,stratext,env',
    'pbdb_types.csv': 'https://paleobiodb.org/data1.2/taxa/list.csv?all_records&show=ttaph,etbasis,type,locality',
    'pbdb_specs.csv': 'https://paleobiodb.org/data1.2/specs/list.csv?all_records',
    'pbdb_measurements.csv': 'https://paleobiodb.org/data1.2/specs/measurements.csv?all_records',
    'traits/now_species.json': 'https://nowdatabase-backend-nowdatabase.ext.ocp-prod-0.k8s.it.helsinki.fi/species/all',     # NOW, as its website loads it
    'traits/herbitraits.xlsx': FIGSHARE + '25606121',                # HerbiTraits 1.0, doi 10.6084/m9.figshare.13289399
    'traits/phylacine.csv': 'https://raw.githubusercontent.com/MegaPast2Future/PHYLACINE_1.2/master/Data/Traits/Trait_data.csv',       # doi 10.5061/dryad.bp26v20
    'traits/avotrex.csv': 'https://raw.githubusercontent.com/avotrex/avotrex-data/main/data/v1.0/Avotrex_traits_v1.csv',    # AVOTREX 1.0, doi 10.5061/dryad.zgmsbcckk
    'traits/dinosaurs.xls': ARTICLES + 'PMC4011683.1/pbio.1001853.s011.xls',         # doi 10.1371/journal.pbio.1001853
    **{f'traits/{short}_{table}.parquet': FISHBASE.format(short, table) for short in ('fb', 'slb') for table in ('species', 'ecology', 'families')},
}
NCBI = 'https://ftp.ncbi.nlm.nih.gov/genomes/ASSEMBLY_REPORTS/assembly_summary_'
GOAT = 'https://goat.genomehubs.org/api/v2/search?result=taxon&taxonomy=ncbi&includeEstimates=false&includeRawValues=true&tidyData=true&size=50000&'
GENOMES = {                          # for the facts about DNA (dna.py)
    'genomes/genbank.txt': NCBI + 'genbank.txt',
    'genomes/genbank_before.txt': NCBI + 'genbank_historical.txt',
    'genomes/refseq.txt': NCBI + 'refseq.txt',
    'genomes/animals.csv': 'https://datadiversitylab.github.io/ACC/data/ACCDBJun28.csv',         # Animal Chromosome Counts, doi 10.1111/jeb.13884
    'genomes/birds.xlsx': 'https://sites.unipampa.edu.br/birdchromosomedatabase/files/2026/07/data-of-chromosome-number-in-birds-v7-2026.xlsx',       # doi 10.1159/000507768
    **{f'genomes/plants_{group}.csv': f'https://ccdb.tau.ac.il/services/countsFull/?majorGroup={group}&format=csv' for group in ('Angiosperms', 'Gymnosperms', 'Pteridophytes', 'Bryophytes')},        # doi 10.1111/nph.13191
    **{f'genomes/{name}.tsv': f'{GOAT}query={urllib.parse.quote(f"tax_rank(species) AND {field}>0")}&fields={field}' for name, field in (('sizes', 'c_value'), ('estimates', 'genome_size_kmer'))},      # doi 10.12688/wellcomeopenres.18658.1
}
VIRUSES = {                          # for the map of the viruses (virus_map.py) and for their hosts (virus_hosts.py)
    'viruses/msl41.xlsx': 'https://ictv.global/sites/default/files/MSL/ICTV_Master_Species_List_2025_MSL41.v1.xlsx',
    'viruses/vmr41.xlsx': 'https://ictv.global/sites/default/files/VMR/VMR_MSL41.v1.20260729.xlsx',
    'viruses/virushostdb.tsv': 'https://www.genome.jp/ftp/db/virushostdb/virushostdb.tsv',
}
VIRUS_GROUPS = 'viruses/groups41.csv'          # the numbers of the groups of viruses, see virus_groups()
VIRUS_RANKS = {'Realm': '0001013', 'Kingdom': '0000017', 'Phylum': '0000001', 'Subphylum': '0000008', 'Class': '0000002', 'Order': '0000003', 'Suborder': '0000014',
               'Family': '0000004', 'Subfamily': '0000024', 'Genus': '0000005'}          # and what the ontology calls their ranks
COL_RELEASE = '10.48580/dgzzv'       # Catalogue of Life 2026, base release
PREFIX = '''PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX schema: <http://schema.org/> '''
ARTICLE = '?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . ?i wikibase:sitelinks ?links'
WIKIDATA = {
    'enwiki_ott.csv': f'SELECT ?ott ?i ?title ?links WHERE {{ ?i wdt:P9157 ?ott . {ARTICLE} }}',
    'enwiki_col.csv': f'SELECT ?col ?i ?title ?links WHERE {{ ?i wdt:P10585 ?col . {ARTICLE} }}',
    'pbdb.csv': f'SELECT ?pbdb ?i ?title ?links WHERE {{ ?i wdt:P10907 ?pbdb . {ARTICLE} }}',
    'fossilwiki.csv': f'SELECT ?i ?name ?title ?links WHERE {{ ?i wdt:P31 wd:Q23038290 ; wdt:P225 ?name . {ARTICLE} }}',
    'fossil.csv': 'SELECT ?i ?name ?ott WHERE { ?i wdt:P31 wd:Q23038290 ; wdt:P225 ?name . OPTIONAL { ?i wdt:P9157 ?ott } }',
    'crosses.csv': f'SELECT ?i ?name ?title ?links WHERE {{ ?i wdt:P105 wd:Q1306176 ; wdt:P225 ?name . {ARTICLE} }}',         # between two species
    'english.csv': 'SELECT ?ott ?i ?n WHERE { ?i wdt:P9157 ?ott . ?i wdt:P1843 ?n . FILTER(LANG(?n)="en") }',
    'iucn.csv': 'SELECT ?name ?ott ?st WHERE { ?i wdt:P141 ?st ; wdt:P225 ?name . OPTIONAL { ?i wdt:P9157 ?ott } }',
}

# Every item of Wikidata that is an organism or a group: article, picture, ids, scientific name, and the group around it.
NAMED = '?i wdt:P225 ?n'
ITEMS = {
    'title.csv': f'SELECT ?i ?title WHERE {{ {NAMED} . ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title }}',
    'simple.csv': f'SELECT ?i ?title WHERE {{ {NAMED} . ?a schema:about ?i ; schema:isPartOf <https://simple.wikipedia.org/> ; schema:name ?title }}',
    'image.csv': f'SELECT ?i ?img WHERE {{ {NAMED} ; wdt:P18 ?img }}',
    'name.csv': 'SELECT ?i ?name WHERE { ?i wdt:P225 ?name }',
    'parent.csv': 'SELECT ?i ?up WHERE { ?i wdt:P171 ?up }',
    'ott.csv': 'SELECT ?i ?ott WHERE { ?i wdt:P9157 ?ott }',
    'pbdb.csv': 'SELECT ?i ?id WHERE { ?i wdt:P10907 ?id }',
    'col.csv': 'SELECT ?i ?id WHERE { ?i wdt:P10585 ?id }',
    'inat.csv': 'SELECT ?i ?id WHERE { ?i wdt:P3151 ?id }',
}
# What the pictures of these entries show, as Wikimedia Commons says it in its structured data ("depicts"). Commons is asked for the pictures that Wikidata uses.
SHOWN = '''SELECT ?img ?i WHERE { SERVICE <https://qlever.dev/api/wikidata> { SELECT DISTINCT ?img WHERE { ?t wdt:P225 ?n ; wdt:P18 ?img } } ?m schema:url ?img ; wdt:P180 ?i }'''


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
    """From Open Tree: the studies of dated_trees.csv with their trees, and which paper is behind each dated study."""
    more = {r['study'] for r in curated('dated_trees.csv')}
    for study in sorted(more):
        get(f'https://api.opentreeoflife.org/v3/study/{study}', os.path.join(RAW, 'studies', f'{study}.json'))
    path = os.path.join(RAW, 'studies.json')
    if os.path.exists(path):
        with open(path, encoding='utf8') as f:
            if more <= json.load(f).keys():
                return
    with open(os.path.join(RAW, 'node_ages.json'), encoding='utf8') as f:
        used = more | {r['source_id'].split('@')[0] for rows in json.load(f)['node_ages'].values() for r in rows}
    ask = urllib.request.Request('https://api.opentreeoflife.org/v3/studies/find_studies', b'{"verbose": true}', {**AGENT, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(ask, timeout=600) as r:
        every = [{k.removeprefix('ot:'): v for k, v in x.items()} for x in json.load(r)['matched_studies']]
    with open(path, 'w', encoding='utf8') as f:
        json.dump({x['studyId']: x for x in every if x['studyId'] in used}, f, ensure_ascii=False)
    log('studies.json', len(used))


def index_fungorum():
    """Two people can give a fungus the same name as another one, and Index Fungorum has a record for each. If the Catalogue has an older name from another
    record than Open Tree, then only Index Fungorum tells who gave the name and which one is in use now. Also the fungi of without_author(). A few thousand
    short questions, each with the number of a record: about five minutes."""
    path = os.path.join(RAW, 'index_fungorum.csv')
    if os.path.exists(path):
        return
    known, older, wanted = collections.defaultdict(set), set(), set(without_author()['if'])
    for name, state, link, i, up in lists.rows(lists.usages('col.zip', fields := ['scientificName', 'status', 'link', 'ID', 'parentID']), *fields):
        number = status.record(link or '')
        if number.startswith('if:'):
            known[number].add(i if state in lists.ACCEPTED else up)
            if state not in lists.ACCEPTED:
                older.add(status.plain(name))
    with open(os.path.join(RAW, 'ott', 'taxonomy.tsv'), encoding='utf8') as f:
        for c in (line.split('\t|\t', 5) for line in f):
            if 'if:' in c[4] and status.plain(c[2]) in older:
                wanted |= {int(i[3:]) for i in c[4].split(',') if i.startswith('if:') and i[3:].isdigit() and len(known[i]) != 1}
    fields = {'name': 'NAME OF FUNGUS', 'author': 'AUTHORS', 'year': 'YEAR OF PUBLICATION', 'status': 'NAME STATUS', 'flag': 'STS FLAG',
              'first': 'BASIONYM RECORD NUMBER', 'current': 'CURRENT NAME', 'current_record': 'CURRENT NAME RECORD NUMBER'}

    def read(text):
        found = (re.search(f'<{x}>(.*?)</{x}>', text, re.S) for x in (x.replace(' ', '_x0020_') for x in fields.values()))
        return [' '.join(html.unescape(m[1]).split()) if m else '' for m in found]
    ask_each(path, 'https://www.indexfungorum.org/ixfwebservice/fungus.asmx/NameByKey?NameKey={}', wanted, fields, read)


@functools.cache
def without_author():
    """See lists.py."""
    with open(os.path.join(RAW, 'opentree', 'labelled_supertree', 'labelled_supertree.tre'), encoding='utf8') as f:
        return lists.without_author({int(o) for o in re.findall(r'ott(\d+)', f.read())})


def gbif_records():
    """Open Tree has many names from GBIF that GBIF has taken out of its list since then. Their records are still there, and they tell who gave the name. This is
    needed where such a name may be a species of the Catalogue under another genus or in another spelling. About 23,000 short questions: about 20 minutes."""
    path = os.path.join(RAW, 'gbif_records.csv')
    if os.path.exists(path):
        return
    fields = {'name': 'canonicalName', 'author': 'authorship'}

    def read(text):
        found = json.loads(text)
        return [' '.join((found.get(x) or '').split()) for x in fields.values()]
    ask_each(path, 'https://api.gbif.org/v1/species/{}', without_author()['gbif'], fields, read)


def virus_groups():
    """The numbers of the groups of viruses at ICTV, by which the website finds saved groups again. The table of the official list has only those of the species.
    All others are in the ontology that ICTV and the EVORA project make of this list (doi 10.1093/gigascience/giag089). EMBL-EBI's Ontology Lookup Service gives
    it out, 50 groups at a time: about ten minutes."""
    path, rank_is, rows = os.path.join(RAW, VIRUS_GROUPS), 'http://purl.obolibrary.org/obo/TAXRANK_', []
    if os.path.exists(path):
        return
    for rank, code in VIRUS_RANKS.items():
        page, pages = 0, 1
        while page < pages:
            ask = urllib.parse.urlencode({f'{rank_is}1000000': rank_is + code, 'size': 50, 'page': page})
            found = json.loads(answer('https://www.ebi.ac.uk/ols4/api/v2/ontologies/ictv/classes?' + ask))
            rows += [[rank, e['label'][0], e['curie'], e['http://www.w3.org/2002/07/owl#versionInfo']] for e in found['elements']]
            page, pages = page + 1, found['totalPages']
    with open(path + '.part', 'w', encoding='utf8', newline='') as f:
        csv.writer(f).writerows([['rank', 'name', 'number', 'release'], *rows])
    os.rename(path + '.part', path)
    log(os.path.basename(path), len(rows))


def answer(url):
    """The text of a short answer. Tries a few times."""
    for wait in (3, 10, 30, 60):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60) as r:
                return r.read().decode('utf8', 'replace')
        except OSError as e:
            log(url, e)
            time.sleep(wait)
    raise SystemExit('No answer from ' + url)


def ask_each(path, url, numbers, fields, read):
    """Asks a website for many records by number, five at a time, and writes a table. read: text of the answer -> the fields."""
    with concurrent.futures.ThreadPoolExecutor(5) as pool, open(path + '.part', 'w', encoding='utf8', newline='') as f:
        out = csv.writer(f)
        out.writerow(['record', *fields])
        out.writerows(pool.map(lambda number: [number, *read(answer(url.format(number)))], sorted(numbers)))
    os.rename(path + '.part', path)
    log(os.path.basename(path), len(numbers))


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


def unzip(folder):
    """Unpacks folder.zip into its own folder."""
    target = os.path.join(RAW, folder)
    if os.path.isdir(target):
        return
    shutil.rmtree(target + '.part', ignore_errors=True)
    with zipfile.ZipFile(target + '.zip') as z:
        z.extractall(target + '.part')            # never writes outside of this folder
    os.rename(target + '.part', target)


def genomes():
    """The lists for the facts about DNA. NCBI's names must not be older than its list of genomes."""
    get(FILES['ncbi.tgz'], os.path.join(RAW, 'ncbi.tgz'))
    unpack('ncbi.tgz', 'ncbi', '')
    for name, url in GENOMES.items():
        get(url, os.path.join(RAW, name), {**AGENT, 'Accept': 'text/tab-separated-values'} if url.startswith(GOAT) else AGENT)


def main():
    if sys.argv[1:] == ['genomes']:
        return genomes()
    for name, url in {**FILES, **TRAITS, **VIRUSES}.items():
        get(url, os.path.join(RAW, name))
    genomes()
    studies()
    unpack('opentree.tgz', 'opentree', 'opentree16.1_tree')
    unpack('ott.tgz', 'ott', 'ott3.7.3')
    for folder in ('wcvp', 'traits/amniote', 'traits/amphibio', 'traits/anage', 'traits/leptraits'):
        unzip(folder)
    with zipfile.ZipFile(os.path.join(RAW, 'col.zip')) as z:
        if COL_RELEASE not in z.read('metadata.yaml').decode():
            log(f'NOTE: this Catalogue of Life is not release {COL_RELEASE}, so results will differ from the published files')
    for folder, questions in (('wikidata', WIKIDATA), ('items', ITEMS)):
        for name, query in questions.items():     # QLever answers large Wikidata questions that the main service cannot
            url = 'https://qlever.dev/api/wikidata?' + urllib.parse.urlencode({'query': PREFIX + query})
            get(url, os.path.join(RAW, folder, name), {**AGENT, 'Accept': 'text/csv'})
    get('https://qlever.dev/api/wikimedia-commons?' + urllib.parse.urlencode({'query': PREFIX + SHOWN}), os.path.join(RAW, 'items/shown.csv'), {**AGENT, 'Accept': 'text/csv'})
    index_fungorum()
    gbif_records()
    virus_groups()
    for name in ('duke_tree.tre', 'grin/VernacularName.tsv'):
        if not os.path.exists(os.path.join(RAW, name)):
            log(f'STILL MISSING: {name}. See the top of this file.')


if __name__ == '__main__':
    main()
