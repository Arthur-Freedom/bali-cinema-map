"""Film language from open data: Wikidata's original language (P364), then the language field of a
film's English or Indonesian Wikipedia infobox. Free to reuse, no key.

A film matches when its title is ours, it was released in the listing year or the year before (any
year for a reissue), its runtime is within 15 minutes of ours when both are known, and exactly one
film passes. Every language listed must be understood, or nothing is claimed.
"""
import json
import re
from urllib.parse import unquote, urlencode

from movie_languages import ALIASES, LANGUAGES, title_key

SPARQL = 'https://query.wikidata.org/sparql'
RUNTIME_MINUTES = 15
TITLES_PER_QUERY = 25
ARTICLES_PER_REQUEST = 40
REISSUE = re.compile(r'reissue|encore|director.?s cut|re-?release', re.I)
LISTING_SUFFIX = re.compile(r'\s*\((?:reissue|re-release|imax|3d)\)\s*$', re.I)
# Each title is looked up with Wikidata's own search; durations are normalised to seconds.
QUERY = '''SELECT ?q ?item ?label ?date ?seconds ?lang ?langLabel ?iso1 ?iso3 ?enwiki ?idwiki WHERE {
  VALUES ?q { %s }
  SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch";
    mwapi:search ?q; mwapi:language "%s"; mwapi:limit "10". ?item wikibase:apiOutputItem mwapi:item. }
  ?item rdfs:label ?label . FILTER(LANG(?label) IN ("en", "id", "mul"))
  OPTIONAL { ?item wdt:P577 ?date }
  OPTIONAL { ?item p:P2047/psn:P2047/wikibase:quantityAmount ?seconds }
  OPTIONAL { ?item wdt:P364 ?lang .
    OPTIONAL { ?lang rdfs:label ?langLabel . FILTER(LANG(?langLabel) = "en") }
    OPTIONAL { ?lang wdt:P218 ?iso1 } OPTIONAL { ?lang wdt:P220 ?iso3 } }
  OPTIONAL { ?enwiki schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
  OPTIONAL { ?idwiki schema:about ?item ; schema:isPartOf <https://id.wikipedia.org/> }
}'''
INFOBOX = re.compile(r'\{\{\s*(?:Infobox film|Kotak info film)\b', re.I)
INFOBOX_FIELDS = {'en': {'language': ('language',), 'runtime': ('runtime',), 'released': ('released', 'release_date')},
                  'id': {'language': ('bahasa', 'language'), 'runtime': ('durasi', 'runtime'),
                         'released': ('rilis', 'tanggal rilis', 'released')}}


def listing_title(movie):
    return LISTING_SUFFIX.sub('', movie['title']).strip()


def release_ok(movie, years, minutes, runtime):
    """The listing year or the year before (any year for a reissue); runtime within 15 minutes."""
    year = int(movie['id'].split('/')[0])
    reissue = bool(REISSUE.search(movie['title']))
    if not years or not (reissue or any(year - 1 <= found <= year for found in years)):
        return False
    return not (minutes and runtime) or any(abs(found - runtime) <= RUNTIME_MINUTES for found in minutes)


def wikidata_items(movies, fetch_text):
    """Wikidata items found by searching each title in English and Indonesian, in few requests."""
    titles = sorted({listing_title(movie) for movie in movies.values()})
    items = {}
    for language in ('en', 'id'):
        for start in range(0, len(titles), TITLES_PER_QUERY):
            values = ' '.join(json.dumps(title) for title in titles[start:start + TITLES_PER_QUERY])
            body = {'query': QUERY % (values, language), 'format': 'json'}
            for row in json.loads(fetch_text(SPARQL, body))['results']['bindings']:
                add_row(items, {key: value['value'] for key, value in row.items()})
    return items


def add_row(items, row):
    qid = row['item'].rsplit('/', 1)[-1]
    item = items.setdefault(qid, {'qid': qid, 'searched': set(), 'labels': set(), 'years': set(), 'minutes': set(),
                                  'languages': {}, 'enwiki': None, 'idwiki': None})
    item['searched'].add(row['q'])
    item['labels'].add(row['label'])
    if row.get('date', '')[:4].isdigit():
        item['years'].add(int(row['date'][:4]))
    if row.get('seconds'):
        item['minutes'].add(float(row['seconds']) / 60)
    if row.get('lang'):
        language = item['languages'].setdefault(row['lang'], {})
        for key in ('langLabel', 'iso1', 'iso3'):
            if row.get(key):
                language[key] = row[key]
    for wiki in ('enwiki', 'idwiki'):
        item[wiki] = row.get(wiki) or item[wiki]


def wikidata_codes(item):
    """Site codes for the item's original languages; [] if any cannot be read."""
    codes = []
    for language in item['languages'].values():
        code = next((candidate for candidate in (language.get('iso3'), language.get('iso1')) if candidate in LANGUAGES),
                    None) or ALIASES.get((language.get('langLabel') or '').casefold())
        if not code:
            return []
        codes.append(code)
    return sorted(set(codes))


def title_hits(movie, items):
    title = listing_title(movie)
    key = title_key(title)
    return [item for item in items.values()
            if title in item['searched'] and any(title_key(label) == key for label in item['labels'])]


def wikidata_language(movie, runtime, items, checked_at):
    passing = [item for item in title_hits(movie, items) if release_ok(movie, item['years'], item['minutes'], runtime)]
    if len(passing) != 1 or not wikidata_codes(passing[0]):
        return None
    item = passing[0]
    labels = sorted(language.get('langLabel', '') for language in item['languages'].values())
    return {'status': 'verified', 'codes': wikidata_codes(item), 'reportedLanguage': ', '.join(labels),
            'sourceName': 'Wikidata', 'sourceUrl': f'https://www.wikidata.org/wiki/{item["qid"]}',
            'checkedAt': checked_at}


def infobox_field(text, names):
    for name in names:
        found = re.search(r'^\s*\|\s*%s\s*=\s*(.*?)(?=^\s*\||^\}\})' % re.escape(name), text, re.M | re.S | re.I)
        if found and found.group(1).strip():
            return found.group(1).strip()
    return ''


def infobox_languages(value):
    """Language names from an infobox value: links, plain lists or comma-separated text."""
    value = re.sub(r'<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->', '', value, flags=re.S)
    names = [link.split('|')[-1] for link in re.findall(r'\[\[([^\]]+)\]\]', value)]
    if not names:
        value = re.sub(r'\{\{(?:plainlist|ubl|unbulleted list|hlist|flatlist)\s*\|?', '', value, flags=re.I)
        names = [part for part in re.split(r'[\n*|,{}]|<br\s*/?>', value) if part.strip()]
    names = [re.sub(r'^bahasa\s+', '', re.sub(r'\s+language$', '', name.strip(), flags=re.I), flags=re.I) for name in names]
    return [name for name in names if name]


def article(text, wiki):
    """Language names, release years and runtime of a film article, or None if it is not a film."""
    if not INFOBOX.search(text):
        return None
    fields = INFOBOX_FIELDS[wiki]
    runtime = infobox_field(text, fields['runtime'])
    minutes = re.search(r'(\d{2,3})\s*(?:min|menit)', runtime) or re.search(r'\b(\d{2,3})\b', runtime)
    return {'names': infobox_languages(infobox_field(text, fields['language'])),
            'years': {int(year) for year in re.findall(r'\b(19\d\d|20\d\d)\b', infobox_field(text, fields['released']))},
            'minutes': {int(minutes.group(1))} if minutes else set()}


def article_title(url):
    return unquote(url.rsplit('/wiki/', 1)[-1]).replace('_', ' ')


def wikipedia_articles(wiki, urls, fetch_text):
    """{article url: parsed article} for one wiki, 40 articles a request."""
    titles = sorted({article_title(url) for url in urls})
    by_title = {}
    for start in range(0, len(titles), ARTICLES_PER_REQUEST):
        query = urlencode({'action': 'query', 'prop': 'revisions', 'rvprop': 'content', 'rvslots': 'main',
                           'titles': '|'.join(titles[start:start + ARTICLES_PER_REQUEST]), 'format': 'json',
                           'formatversion': 2, 'redirects': 1})
        data = json.loads(fetch_text(f'https://{wiki}.wikipedia.org/w/api.php?{query}'))['query']
        renamed = {entry['to']: entry['from'] for key in ('normalized', 'redirects') for entry in data.get(key, [])}
        for page in data.get('pages', []):
            text = ((page.get('revisions') or [{}])[0].get('slots', {}).get('main', {}).get('content', ''))
            title = page.get('title', '')
            while title in renamed and title not in titles:
                title = renamed.pop(title)
            by_title[title] = article(text, wiki)
    return {url: by_title.get(article_title(url)) for url in urls}


def wikipedia_language(movie, runtime, items, articles, wiki, checked_at):
    passing = {}
    for item in title_hits(movie, items):
        url = item[wiki + 'wiki']
        found = articles.get(url) if url else None
        if found and found['names'] and release_ok(movie, found['years'], found['minutes'], runtime):
            passing[item['qid']] = (url, found)
    if len(passing) != 1:
        return None
    url, found = next(iter(passing.values()))
    codes = [ALIASES.get(name.casefold()) for name in found['names']]
    if not all(codes):
        return None
    return {'status': 'verified', 'codes': sorted(set(codes)), 'reportedLanguage': ', '.join(found['names']),
            'sourceName': 'Wikipedia', 'sourceUrl': url, 'checkedAt': checked_at}


def find_languages(movies, runtimes, fetch_text, checked_at):
    """{movie id: languageInfo}: Wikidata first, then English, then Indonesian Wikipedia.
    Raises OSError/ValueError/KeyError if Wikidata cannot be read."""
    items = wikidata_items(movies, fetch_text)
    found = {}
    for movie_id, movie in movies.items():
        info = wikidata_language(movie, runtimes.get(movie_id), items, checked_at)
        if info:
            found[movie_id] = info
    for wiki in ('en', 'id'):
        pending = {movie_id: movie for movie_id, movie in movies.items() if movie_id not in found}
        urls = {item[wiki + 'wiki'] for movie in pending.values() for item in title_hits(movie, items) if item[wiki + 'wiki']}
        if not urls:
            continue
        try:
            articles = wikipedia_articles(wiki, urls, fetch_text)
        except (OSError, ValueError, KeyError) as error:
            print(f'Wikipedia ({wiki}) unavailable for film languages: {type(error).__name__}: {error}', flush=True)
            continue
        for movie_id, movie in pending.items():
            info = wikipedia_language(movie, runtimes.get(movie_id), items, articles, wiki, checked_at)
            if info:
                found[movie_id] = info
    return found
