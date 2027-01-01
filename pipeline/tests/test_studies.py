"""The words for the food of fossil mammals have to fit together. If one is missing in a list, its facts silently disappear."""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import studies  # noqa: E402


def test_every_food_is_known_everywhere():
    fine, page = set(studies.FOOD.values()), open(os.path.join(os.path.dirname(__file__), '../../site/js/fossil-facts.js'), encoding='utf8').read()
    words = set(re.findall(r'(\w+): \'', page[page.index('const EATEN = {'):page.index('const EVIDENCE = {')]))
    assert fine == set().union(*studies.FITS.values()) == set(studies.AGREES)
    assert fine | set(studies.BROAD.values()) <= words
