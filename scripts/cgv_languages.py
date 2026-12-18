"""Film language from CGV Indonesia's own movie pages, for films LSF has not listed yet.

CGV has no cinema in Bali, but it lists the same national releases, usually before LSF's guide
does, each with an explicit `language` field (measured 18 Dec 2026: 87 of 88 agree with LSF).
Only that field is read. CGV's subtitles vary by CGV listing and are not published.
"""
from datetime import date
import json
import re

from movie_languages import title_key

CGV_LIST = 'https://www.cgv.id/en/movies'
CGV_INFO = 'https://www.cgv.id/en/movies/info/{}'
# CGV's own labels. "Other" (festival slots) and "Indian" (not a language) stay unknown, as does
# anything else not listed here.
CGV_LANGUAGES = {'bahasa indonesia': 'id', 'english': 'en', 'japanese': 'ja', 'korean': 'ko', 'french': 'fr',
                 'thailand': 'th', 'chinese': 'zh'}
OPENING_WINDOW_DAYS = 45    # CGV's opening date within this many days of our first sighting
TRUNCATED_TITLE = 30        # JadwalNonton cuts long titles; a key this long may be a prefix of CGV's
MAX_RECORDS = 6             # one film's editions (INFINITY VISION, 3D...) are separate CGV records
TITLE_PREFIX = re.compile(r'^(?:\((?:infinity vision|promo|imax|4dx|screenx)\)\s*|fs:\s*|cinema talk:\s*'
                          r'|[a-z]{2,5} 20\d\d:\s*)+')     # "KIFF 2026:", "KF 2026:" festival slots
TITLE_SUFFIX = re.compile(r'\s*\((?:3d|imax|4dx|infinity vision|20\d\d)\)\s*$')
RSC_CHUNK = re.compile(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', re.S)


def rsc_text(html):
    """CGV's pages carry their data as Next.js chunks; each is a JSON string literal.
    Decoding each one (not replacing escapes by hand) keeps quotes in synopses intact."""
    return ''.join(json.loads(chunk) for chunk in RSC_CHUNK.findall(html))


def movie_list(html):
    """[{id, name, opening_date}] for films now playing and upcoming."""
    text, films = rsc_text(html), []
    for key in ('moviePlayings', 'movieUpcomings'):
        start = text.find(f'"{key}":')
        if start < 0:
            continue
        items, _ = json.JSONDecoder().raw_decode(text[start + len(key) + 3:].lstrip())
        films += [{field: item.get(field) for field in ('id', 'name', 'opening_date')}
                  for item in items if isinstance(item, dict) and item.get('id') and item.get('name')]
    if not films:
        raise ValueError('CGV movie list not found')
    return films


def movie_language(html, cgv_id):
    """The `language` label of one film's info page, or None."""
    text = rsc_text(html)
    start = text.find('{"id":"%s"' % cgv_id)
    if start < 0:
        return None
    record, _ = json.JSONDecoder().raw_decode(text[start:])
    language = record.get('language')
    return language.strip() if isinstance(language, str) else None


def cgv_title_key(title):
    value = title.casefold()
    for _ in range(3):
        value = TITLE_SUFFIX.sub('', TITLE_PREFIX.sub('', value))
    return title_key(value)


def matching_films(movie, films, first_seen):
    """CGV records of this film: the same title once CGV's labels are removed (or a cut-off title
    of 30+ letters that starts CGV's), opening within 45 days of our first sighting. Runtime is not
    compared: JadwalNonton's is sometimes wrong (Avengers: Doomsday 165 min, 150 everywhere else)."""
    ours = cgv_title_key(movie['title'])
    found = []
    for film in films:
        theirs = cgv_title_key(film['name'])
        same = theirs == ours or (len(ours) >= TRUNCATED_TITLE and theirs.startswith(ours))
        try:
            gap = abs((date.fromisoformat(film['opening_date']) - first_seen).days)
        except (TypeError, ValueError):
            continue
        if ours and same and gap <= OPENING_WINDOW_DAYS:
            found.append(film)
    return found


def find_languages(movies, first_seen, fetch_text, checked_at):
    """{movie id: languageInfo} for the movies CGV names one language for. Every CGV record of the
    film with a usable label must agree ("THE INTERN" is Korean in one record, English in another:
    nothing is claimed). Raises OSError/ValueError if CGV cannot be read."""
    films = movie_list(fetch_text(CGV_LIST))
    labels, found = {}, {}
    for movie_id, movie in movies.items():
        records = matching_films(movie, films, first_seen[movie_id])
        if not records or len(records) > MAX_RECORDS:
            continue
        usable = {}
        for record in records:
            if record['id'] not in labels:
                labels[record['id']] = movie_language(fetch_text(CGV_INFO.format(record['id'])), record['id'])
            code = CGV_LANGUAGES.get((labels[record['id']] or '').casefold())
            if code:
                usable[record['id']] = code
        if len(set(usable.values())) == 1:
            first = next(iter(usable))
            found[movie_id] = {'status': 'verified', 'codes': [usable[first]], 'reportedLanguage': labels[first],
                               'sourceName': 'CGV', 'sourceUrl': CGV_INFO.format(first), 'checkedAt': checked_at}
    return found
