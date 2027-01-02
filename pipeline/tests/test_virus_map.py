"""The numbers of the groups of viruses. People have saved groups by them, so they must fit the official list, and a new list must not change them unseen. A made-up list."""
import json

import pytest

import fetch
import virus_map

RELEASE = virus_map.RELEASE.split('(')[1].split(')')[0]
SPECIES = [dict(Species=name, ICTV_ID=number, **{rank: groups.get(rank, '') for rank in virus_map.EVERY_RANK}) for name, number, groups in (
    ('Lyssavirus rabies', 'ICTV1', dict(Realm='Riboviria', Order='Mononegavirales', Family='Rhabdoviridae', Subfamily='Alpharhabdovirinae', Genus='Lyssavirus')),
    ('Alphacoronavirus suis', 'ICTV2', dict(Realm='Riboviria', Order='Nidovirales', Family='Coronaviridae', Genus='Alphacoronavirus')),
    ('Deltavirus italiense', 'ICTV3', dict(Realm='Ribozyviria', Genus='Deltavirus')))]
GROUPS = [('Realm', 'Riboviria', 'ICTV11'), ('Realm', 'Ribozyviria', 'ICTV12'), ('Order', 'Mononegavirales', 'ICTV13'), ('Order', 'Nidovirales', 'ICTV14'), ('Family', 'Rhabdoviridae', 'ICTV15'),
          ('Family', 'Coronaviridae', 'ICTV16'), ('Subfamily', 'Alpharhabdovirinae', 'ICTV17'), ('Genus', 'Lyssavirus', 'ICTV18'), ('Genus', 'Alphacoronavirus', 'ICTV19'), ('Genus', 'Deltavirus', 'ICTV20')]
# the table in the list of everything that has another name now or was taken out. A species is no group
CHANGED = [('family>order', 'Riboviria;Oldviridae', 'Riboviria;Nidovirales', 'ICTV14'), ('genus', 'Riboviria;Gonevirus', '', 'ICTV99'), ('species', 'Riboviria;Oldvirus;Oldvirus suis', 'Riboviria;Nidovirales;Coronaviridae;Alphacoronavirus;Alphacoronavirus suis', 'ICTV2')]


@pytest.fixture
def read(tmp_path, monkeypatch):
    """Reads a file with these groups, next to an official list with these changes."""
    def read(groups, changed=CHANGED):
        lines = [','.join((*g, RELEASE)[:4]) for g in groups]
        (tmp_path / virus_map.GROUPS).write_text('\n'.join(['rank,name,number,release', *lines]), encoding='utf8')
        monkeypatch.setattr(virus_map, 'raw', lambda *parts: str(tmp_path / parts[-1]))
        monkeypatch.setattr(virus_map, 'table', lambda file, column: [dict(zip(('Rank', 'Old Name', 'New Name', 'ICVD_ID'), c)) for c in changed])
        return virus_map.numbers_of({s['Species']: s for s in SPECIES})
    return read


def test_every_group_of_the_list_gets_its_number(read):
    assert read(GROUPS) == {name: number for _, name, number in GROUPS}


@pytest.mark.parametrize('wrong, groups', [
    ('Deltavirus', GROUPS[:-1]),                                                       # one is missing
    ('Newvirus', [*GROUPS, ('Genus', 'Newvirus', 'ICTV21')]),                          # one is not in the list
    ('Deltavirus', [*GROUPS[:-1], ('Family', 'Deltavirus', 'ICTV20')]),                # another rank
    ('Deltavirus', [*GROUPS[:-1], ('Genus', 'Deltavirus', 'ICTV20', 'MSL1')]),         # from another release
    ('9 numbers', [*GROUPS[:-1], ('Genus', 'Deltavirus', 'ICTV19')]),                  # two groups with one number
    ('does not fit', [*GROUPS[:-1], ('Genus', 'Deltavirus', 'ICTV3')]),                # the number of a species
    ('Oldviridae', [g for g in GROUPS if g[1] != 'Nidovirales'] + [('Order', 'Nidovirales', 'ICTV22')]),          # the list itself says another number
    ('Gonevirus', [*GROUPS[:-1], ('Genus', 'Deltavirus', 'ICTV99')]),                  # the number of a group that the list has taken out
])
def test_the_script_stops_if_the_numbers_do_not_fit_the_list(read, wrong, groups):
    with pytest.raises(SystemExit, match=wrong):
        read(groups)


def test_the_map_on_the_website_has_a_number_for_every_name():
    with open(f'{virus_map.OUT}/viruses/map.json', encoding='utf8') as f:
        found = json.load(f)
    names, known = [name for name in virus_map.names_in(found) if name], virus_map.known(found)
    assert len(names) == len(set(names)) == len(found['numbers'].split())
    assert len(known) == len(names) + found['species'].count('\n') + 1
    assert [known[i] for i in ('ICTV201907161', 'ICTV201907121', 'ICTV20186105', 'ICTV19750006', 'ICTV20091081', 'ICTV19710311')] == ['Floreoviria', 'Peploviricota', 'Cornidovirineae', 'Coronaviridae', 'Alphacoronavirus', 'Lyssavirus rabies']


def test_a_new_list_names_everything_that_somebody_may_have_saved():
    def on(families, rabies='Lyssavirus rabies\t\t\t\t\t\tICTV1'):
        return dict(realms=[['Riboviria', 2, 1, 0, 0, []], ['?', 1, 1, 0, 0, []]], groups=[[[[3, 'Aclass'], [4, 'Aorder']], -1, 0, 0, 0]], families=[*([name, 0, 0, 0, 1, 1, 0, [], 0] for name in families), ['', 1, 0, 0, 1, 1, -1, [], 0]],
                    subfamilies=[], genera=[['Lyssavirus', 0, 0, 0, 1, 1, -1]], numbers=' '.join(['11', '12', '13', *families.values(), '18']), species=rabies)
    before = on({'Rhabdoviridae': '15', 'Filoviridae': '16', 'Flaviviridae': '17'})
    assert virus_map.changes(before, before) == ([], [])
    now = on({'Newviridae': '15', 'Filoviridae': '26', 'Aliusviridae': '27'}, 'Lyssavirus alius\t\t\t\t\t\tICTV1')
    assert virus_map.changes(before, now) == (['Lyssavirus rabies -> Lyssavirus alius', 'Rhabdoviridae -> Newviridae'], ['Filoviridae', 'Flaviviridae'])
    del before['numbers']                                    # as it was before the groups had numbers
    assert virus_map.changes(before, now) == (['Lyssavirus rabies -> Lyssavirus alius'], [])


def test_the_numbers_are_fetched_page_by_page(tmp_path, monkeypatch):
    def answer(url):
        code, page = url.split('TAXRANK_')[-1].split('&')[0], int(url.split('page=')[1])
        names = {'0000004': ['Coronaviridae', 'Filoviridae', 'Poxviridae'], '0000005': ['Lyssavirus']}.get(code, [])
        found = [{'label': [name], 'curie': f'ICTV{len(name)}', 'http://www.w3.org/2002/07/owl#versionInfo': 'MSL41'} for name in names[page * 2:page * 2 + 2]]
        return json.dumps({'elements': found, 'totalPages': (len(names) + 1) // 2})
    (tmp_path / 'viruses').mkdir()
    monkeypatch.setattr(fetch, 'RAW', str(tmp_path))
    monkeypatch.setattr(fetch, 'answer', answer)
    fetch.virus_groups()
    assert (tmp_path / fetch.VIRUS_GROUPS).read_text(encoding='utf8').split() == ['rank,name,number,release', 'Family,Coronaviridae,ICTV13,MSL41', 'Family,Filoviridae,ICTV11,MSL41', 'Family,Poxviridae,ICTV10,MSL41', 'Genus,Lyssavirus,ICTV10,MSL41']
