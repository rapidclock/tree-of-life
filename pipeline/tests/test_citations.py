"""Short names of studies, from references as Open Tree has them."""
import json
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import citations  # noqa: E402
from citations import short, study_list  # noqa: E402


@pytest.mark.parametrize('reference, name', [
    ('Leslie, A. B., J. M. Beaulieu, H. S. Rai, P. R. Crane, M. J. Donoghue, S. Mathews. 2012. Hemisphere-scale differences in conifer evolutionary dynamics.', 'Leslie and others 2012'),
    ('K. M. Kozak, N. Wahlberg, A. F. E. Neild, 2015, "Multilocus species trees", Systematic Biology', 'Kozak and others 2015'),
    ('Bergh N.G., & Linder H.P. 2009. Cape diversification and repeated out-of-southern-Africa dispersal.', 'Bergh and Linder 2009'),
    ('Tárcia Fernanda da Silva, Ana Lucia Silva, Maria Pena, 2021. A tree.', 'da Silva and others 2021'),
    ('Torres, Chris R; Norell, Mark A; Clarke, Julia A (2020). Bird neurocranial and body mass evolution.', 'Torres and others 2020'),
    ('CRACRAFT J. 2001. Avian evolution, Gondwana biogeography.', 'Cracraft 2001'),
    ('A reference without a year', '')])
def test_short_names(reference, name):
    assert short(reference) == name


def test_the_list_of_studies(monkeypatch, tmp_path):
    known = {'ot_1': dict(studyPublicationReference='Smith, A. (2018). One &amp; <scp>T</scp>wo (\n   Ilex\n   L.). <i>Nature</i>.', studyPublication='https://doi.org/10.1/one'),
             'ot_2': dict(studyPublicationReference='SMITH A. 2018. Another.'),
             'ot_3': dict(studyPublicationReference='No names here', studyPublication='x')}
    (tmp_path / 'studies.json').write_text(json.dumps(known))
    monkeypatch.setattr(citations, 'raw', lambda name: str(tmp_path / name))
    monkeypatch.setattr(citations, 'curated', lambda name: [dict(study='doi:10.1/new', short='', doi='10.1/new', reference='Jin, W.-T., Wei, X.-X., & Wang, X.-Q. (2021). Pines.')])
    assert study_list(['ot_1', 'doi:10.1/new', 'ot_2']) == [
        ['Smith, A. (2018). One & Two (Ilex L.). Nature.', 'https://doi.org/10.1/one', 2018, 'ot_1', 'Smith 2018a'],
        ['Jin, W.-T., Wei, X.-X., & Wang, X.-Q. (2021). Pines.', 'https://doi.org/10.1/new', 2021, 'doi:10.1/new', 'Jin and others 2021'],
        ['SMITH A. 2018. Another.', '', 2018, 'ot_2', 'Smith 2018b']]
    with pytest.raises(SystemExit):
        study_list(['ot_3'])
