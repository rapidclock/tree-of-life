"""How studies are cited: the full reference, and a short name for the cards, such as "Leslie and others 2012".

Open Tree has the references in many forms: "Leslie, A. B., J. M. Beaulieu, H. S. Rai", "K. M. Kozak, N. Wahlberg", "Bergh N.G., & Linder H.P.".
curated/study_citations.csv corrects some of them, and has the papers that are not in Open Tree.
"""
import collections
import html
import json
import re

from common import curated, raw

YEAR = re.compile(r'\b((?:19|20)\d\d)[a-z]?\b')
INITIALS = re.compile(r'(?:[^\W\d_a-zß-ÿ][-.‐ ]*){1,4}(?:Jr\.?)?')                 # "A. B.", "J.-M.", "MA"
SMALL = {'da', 'de', 'del', 'den', 'der', 'di', 'do', 'dos', 'du', 'la', 'le', 'van', 'von', 'zu', 'ter', 'af', 'el', 'uit'}      # they belong to a last name


def last_name(person):
    """"K. M. Kozak" -> "Kozak", "Bergh N.G." -> "Bergh", "Tárcia Fernanda da Silva" -> "da Silva"."""
    words = person.split()
    if len(words) > 1 and INITIALS.fullmatch(words[-1]):
        while len(words) > 1 and INITIALS.fullmatch(words[-1]):
            words.pop()
        return ' '.join(words)
    i = len(words) - 1
    while i > 1 and words[i - 1].lower() in SMALL:
        i -= 1
    return ' '.join(words[i:])


def authors(reference):
    """Last names of the first two authors, and a third one if there are more."""
    year = YEAR.search(reference)
    parts = re.split(r'\s*[,;]\s*(?:&|and\b)?\s*|\s+(?:&|and)\s+', reference[:year.start()].rstrip(' (') if year else '')
    parts, out = [x for x in parts if x.strip(' .')], []
    while parts and len(out) < 3:
        who = parts.pop(0)
        one = sum(w.lower() not in SMALL for w in who.split()) == 1
        if parts and not INITIALS.fullmatch(who) and (INITIALS.fullmatch(parts[0]) or one and not out):        # "Leslie, A. B." or "Torres, Chris R"
            parts.pop(0)
            out.append(who)
        else:
            out.append(last_name(who.strip()))
    return out


def short(reference):
    who, year = authors(reference), YEAR.search(reference)
    if not who or not year:
        return ''
    who = [re.sub(r'(?<=\w\w\w)\.$', '', w.title() if w.isupper() else w) for w in who]
    return f'{who[0]} and others {year[1]}' if len(who) > 2 else f'{" and ".join(who)} {year[1]}'


def tidy(reference):
    """Without marks of a web page, and without the spaces that some references have around italics."""
    plain = html.unescape(re.sub(r'<[^>]+>', '', reference)).replace('\ufeff', '')
    return re.sub(r'(?<=\() | (?=[),.;:])', '', re.sub(r'\s+', ' ', plain)).strip()


def study_list(ids):
    """[full reference, link, year, id, short name] of each study."""
    with open(raw('studies.json'), encoding='utf8') as f:
        known = json.load(f)
    better, out = {r['study']: r for r in curated('study_citations.csv')}, []
    for s in ids:
        x, r = known.get(s, {}), better.get(s, {})
        reference = r.get('reference') or tidy(x['studyPublicationReference'])
        link = f"https://doi.org/{r['doi']}" if r.get('doi') else x.get('studyPublication') or ''
        name = r.get('short') or short(reference)
        if not name:
            raise SystemExit(f'study_citations.csv needs a short name for {s}: {reference[:200]}')
        out.append([reference, link, int(YEAR.search(name)[1]), s, name])
    names = collections.Counter(x[4] for x in out)
    for name in [name for name, n in names.items() if n > 1]:           # as in papers: "2018a" and "2018b"
        for letter, x in zip('abcdef', sorted((x for x in out if x[4] == name), key=lambda x: x[3])):
            x[4] += letter
    return out
