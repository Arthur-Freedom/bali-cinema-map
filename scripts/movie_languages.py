"""Explicit film-language metadata from JadwalNonton, Indonesia's LSF film guide, or open data.

Order: JadwalNonton's own field, then LSF (an exact match, then a careful near match), then a
reviewed distributor record, then fallback_languages.py (CGV, Wikidata, Wikipedia) for films LSF
has not listed yet. Film language is not a guarantee of a particular screening's dubbing or subtitles.
Never infer it from a title, production country, cast, or synopsis language.
"""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlencode, urlparse

from bs4 import BeautifulSoup

LANGUAGES = {
    'en': ('english', 'inggris'), 'id': ('indonesian', 'indonesia'),
    'ko': ('korean', 'korea', 'korea selatan', 'south korean'), 'ja': ('japanese', 'jepang'),
    'zh': ('chinese', 'tionghoa'), 'cmn': ('mandarin', 'mandarin chinese', 'standard chinese', 'standard mandarin'),
    'yue': ('cantonese', 'kanton'),
    'th': ('thai', 'thailand'), 'ms': ('malay', 'melayu'), 'hi': ('hindi',),
    'ta': ('tamil',), 'te': ('telugu',), 'ml': ('malayalam',), 'kn': ('kannada',),
    'fr': ('french', 'perancis', 'prancis'), 'es': ('spanish', 'spanyol'),
    'de': ('german', 'jerman'), 'it': ('italian', 'italia'), 'ar': ('arabic', 'arab'),
    'jv': ('javanese', 'jawa'), 'su': ('sundanese', 'sunda'), 'ban': ('balinese', 'bali'),
    # LSF's English table says "Norwegian" where its Indonesian table may say "Inggris" (Fjord).
    'no': ('norwegian', 'norwegia', 'norsk'), 'ro': ('romanian', 'rumania'), 'he': ('hebrew', 'ibrani'),
    'pt': ('portuguese', 'portugis'), 'ru': ('russian', 'rusia'), 'tr': ('turkish', 'turki'),
    'vi': ('vietnamese', 'vietnam'), 'tl': ('tagalog', 'filipino'), 'fa': ('persian', 'farsi', 'persia'),
    'nl': ('dutch', 'belanda'), 'sv': ('swedish', 'swedia'), 'da': ('danish', 'denmark'), 'pl': ('polish', 'polandia'),
    'uk': ('ukrainian',), 'el': ('greek', 'yunani'), 'bn': ('bengali',), 'pa': ('punjabi',), 'mr': ('marathi',),
    'ur': ('urdu',),
}
ALIASES = {name: code for code, names in LANGUAGES.items() for name in names}
# Reviewed against source pages: same directors, casts, release and runtime.
TITLE_ALIASES = {
    '2026/daniel-and-the-fiery-furnace': ('Daniel : The Fiery Furnace',),
    '2026/reawakened-man': ('REAWAKENED MAN: THE RED',),
    '2026/wind-up-the-movie': ('WIND UP',),
}
# LSF's 2026 rerelease record explicitly identifies the original 2005 film.
# Permit only this reviewed record, with matching title and 105-minute runtime.
REVIEWED_RERELEASES = {
    '2005/fullmetal-alchemist-the-movie-conqueror-of-shamballa': {
        'sourcePath': '/film/fullmetal-alchemist-movie-conqueror-shamballa/1570',
        'sourceYear': '2026', 'runtimeMinutes': 105,
    },
}
REVIEWED_LANGUAGES = json.loads(Path(__file__).with_name('reviewed_languages.json').read_text(encoding='utf-8'))


def title_key(value):
    value = unicodedata.normalize('NFKD', value).casefold()
    return ''.join(c for c in value if c.isalnum())


def language_codes(value):
    if not isinstance(value, str):
        return []
    parts = re.split(r'\s*(?:[,;/&+]|\band\b|\bdan\b)\s*', value.casefold())
    codes = [ALIASES.get(re.sub(r'^bahasa\s+', '', part).strip()) for part in parts]
    # Partially understood labels must not silently become "English only".
    return sorted(set(codes)) if codes and all(codes) else []


def search_keywords(title):
    words = re.findall(r'\w+', title)
    if not words:
        return []
    prefix = ' '.join(words[:2] if len(words[0]) < 4 else words[:1])
    # LSF's search treats punctuation literally: "Ibu Bagaimana" misses
    # "Ibu, Bagaimana". A single significant word still gets full-title checks.
    single = next((word for word in words if len(word) >= 4), words[0])
    return list(dict.fromkeys((prefix, single)))


def reviewed_language(movie, details):
    record = REVIEWED_LANGUAGES.get(movie['id'])
    if not record or title_key(movie['title']) != title_key(record['title']):
        return None
    duration = details.get('runtimeMinutes')
    if not duration or abs(duration - record['runtimeMinutes']) > 10:
        return None
    codes = language_codes(record['reportedLanguage'])
    return {key: record[key] for key in ('reportedLanguage', 'sourceName', 'sourceUrl', 'checkedAt')} | {
        'codes': codes, 'status': 'verified',
    } if codes else None


def valid_lsf_url(url):
    parsed = urlparse(url)
    return (parsed.scheme == 'https' and parsed.netloc == 'lsf.go.id'
            and bool(re.fullmatch(r'/(?:en/)?film/[a-z0-9-]+/\d+', parsed.path)))


def lsf_cards(html):
    """(poster title, link) for each film card on an LSF search page, links checked."""
    cards = []
    for card in BeautifulSoup(html, 'html.parser').select('.movie-img'):
        poster, link = card.select_one('img.poster[alt]'), card.select_one('a[href]')
        if poster and link and valid_lsf_url(link['href']):
            cards.append((poster['alt'], link['href']))
    return cards


def find_lsf_candidates(html, movie):
    titles = {title_key(title) for title in (movie['title'], *TITLE_ALIASES.get(movie['id'], ()))}
    return list(dict.fromkeys(url for alt, url in lsf_cards(html) if title_key(alt) in titles))


PRIOR_YEAR_RUNTIME_MINUTES = 2


def parse_lsf_language(html, movie, details=None, source_url='', allow_prior_year=False):
    soup = BeautifulSoup(html, 'html.parser')
    heading = soup.find('h3')
    titles = (movie['title'], *TITLE_ALIASES.get(movie['id'], ()))
    if not heading or title_key(heading.get_text(' ', strip=True)) not in {title_key(title) for title in titles}:
        return None
    fields = {}
    for item in soup.select('.movie-info-item'):
        label, value = item.find('strong'), item.find('span')
        if label and value:
            fields[label.get_text(' ', strip=True).rstrip(':').casefold()] = value.get_text(' ', strip=True)
    # Match this release, not a same-named older film. Re-releases may retain
    # their original production year, so an explicit premiere year also counts.
    year = movie['id'].split('/')[0]
    years = re.findall(r'\b(?:19|20)\d{2}\b', ' '.join(fields.get(key, '') for key in
                      ('production year', 'premiere date', 'tahun produksi', 'tanggal tayang')))
    duration = re.search(r'\d+', fields.get('duration', fields.get('durasi', '')))
    expected_duration = (details or {}).get('runtimeMinutes')
    rerelease = REVIEWED_RERELEASES.get(movie['id'], {})
    reviewed_rerelease = (rerelease and valid_lsf_url(source_url)
        and urlparse(source_url).path.removeprefix('/en') == rerelease['sourcePath']
        and rerelease['sourceYear'] in years and duration
        and int(duration[0]) == expected_duration == rerelease['runtimeMinutes'])
    if not re.fullmatch(r'\d{4}', year):
        return None
    # A film certified late in the year can carry the previous production year
    # and no premiere date (Pok Ame Ame: produced 2025, in cinemas 2026). Accept
    # that only for the sole same-titled search result, with a near-exact runtime.
    prior_year = (allow_prior_year and set(years) == {str(int(year) - 1)} and duration and expected_duration
                  and abs(int(duration[0]) - expected_duration) <= PRIOR_YEAR_RUNTIME_MINUTES)
    if year not in years and not reviewed_rerelease and not prior_year:
        return None
    if duration and expected_duration and abs(int(duration[0]) - expected_duration) > 10:
        return None
    reported = fields.get('language', fields.get('bahasa', ''))
    codes = language_codes(reported)
    return {'codes': codes, 'reportedLanguage': reported} if codes else None


LSF_SEARCH = ('https://lsf.go.id/en/film', 'https://lsf.go.id/film')
LSF_PAGE_SIZE = 20          # results per search page; a full page may continue on page 2
MAX_CANDIDATES = 3          # more same-titled records than this is too broad to check safely
NEAR_RUNTIME_MINUTES = 2    # a near title must also have a near-exact runtime...
PREMIERE_DAYS = 7           # ...or, for an identical title, a premiere within a week of the listing's
EXTRA_SEARCH_WORDS = 3
SEARCH_STOP_WORDS = {'the', 'of', 'a', 'an', 'and', 'in', 'live', 'viewing', 'movie', 'di', 'dan', 'yang', 'si',
                     'film', 'world', 'tour', 'part'}
# Cinema listings add an edition to the film's title; LSF certifies the film under its own name.
EDITION_SUFFIX = re.compile(r"\s*[-:(]*\s*(?:live action|director'?s cut|\(?re-?issue\)?|encore|remastered|re-?release)"
                            r"\s*\)?\s*$", re.I)
VERIFIED_DAYS = 7           # LSF, JadwalNonton and distributor answers are reused for a week
OPEN_DATA_RECHECK = timedelta(days=1)   # an open-data answer is shown while LSF is re-checked daily
AMBIGUOUS = 'ambiguous'
# Sources asked only when LSF has not listed a film (fallback_languages.py); shown until LSF lists it.
FALLBACK_SOURCES = {'CGV', 'Wikidata', 'Wikipedia'}


def search_lsf(fetch_page, base, keyword):
    """The cards for one search, reading page 2 when page 1 is full."""
    cards = lsf_cards(fetch_page(base + '?' + urlencode({'keyword': keyword})))
    if len(cards) >= LSF_PAGE_SIZE:
        cards += lsf_cards(fetch_page(base + '?' + urlencode({'keyword': keyword, 'page': 2})))
    return cards


def lsf_film(url):
    """LSF's English and Indonesian tables hold separate records of one film under the same slug."""
    return urlparse(url).path.split('/')[-2]


def merge_lsf_records(records):
    """One film's records from both tables. When they report different languages (Fjord: "Norwegian"
    in the English table, "Inggris" in the Indonesian one), the film is listed under both."""
    first = records[0]
    same = [record for record in records if lsf_film(record['sourceUrl']) == lsf_film(first['sourceUrl'])]
    codes = sorted({code for record in same for code in record['codes']})
    if codes == first['codes']:
        return first
    reported = ' / '.join(dict.fromkeys(record['reportedLanguage'] for record in same))
    return {**first, 'codes': codes, 'reportedLanguage': reported}


def strict_lsf_language(movie, details, fetch_page):
    """The full title (or a reviewed alias) on one record per table; both tables are read."""
    for keyword in search_keywords(movie['title']):
        records = []
        for base in LSF_SEARCH:
            candidates = find_lsf_candidates_in(search_lsf(fetch_page, base, keyword), movie)
            matches = []
            # An unexpectedly broad result is ambiguous; do not crawl arbitrary pages.
            if len(candidates) <= MAX_CANDIDATES:
                for url in candidates:
                    info = parse_lsf_language(fetch_page(url), movie, details, url,
                                              allow_prior_year=len(candidates) == 1)
                    if info:
                        matches.append({**info, 'sourceName': 'LSF', 'sourceUrl': url})
            if len(matches) > 1 or len(candidates) > MAX_CANDIDATES:
                if records:
                    break   # the first table already named one film; keep it
                return AMBIGUOUS
            records += matches
        if records:
            return merge_lsf_records(records)
    return None


def find_lsf_candidates_in(cards, movie):
    titles = {title_key(title) for title in (movie['title'], *TITLE_ALIASES.get(movie['id'], ()))}
    return list(dict.fromkeys(url for alt, url in cards if title_key(alt) in titles))


def our_title_keys(movie):
    """The listing's title, a reviewed alias, the JadwalNonton slug, and the title without an edition suffix."""
    slug = movie['id'].split('/', 1)[-1]
    titles = (movie['title'], *TITLE_ALIASES.get(movie['id'], ()), slug.replace('-', ' '),
              EDITION_SUFFIX.sub('', movie['title']))
    return {key for key in map(title_key, titles) if key}


def lsf_title_keys(title):
    """LSF adds an English title in brackets or an "aka" romanisation: "Blue Lock aka Buru Rokku"."""
    titles = {title, re.sub(r'\s*\([^)]*\)', '', title), *re.split(r'\s+aka\s+', title, flags=re.I)}
    return {key for key in map(title_key, titles) if key}


def edit_distance(a, b):
    previous = list(range(len(b) + 1))
    for i, char_a in enumerate(a, 1):
        current = [i]
        for j, char_b in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (char_a != char_b)))
        previous = current
    return previous[-1]


def near_title(ours, theirs):
    """'exact', 'prefix' or 'edit' when two titles name the same film, else None.
    Numbers must be identical, so a sequel ("X 3" and "X 4") never matches."""
    for a in ours:
        for b in theirs:
            if a == b:
                return 'exact'
            if re.findall(r'\d+', a) != re.findall(r'\d+', b):
                continue
            short, long = sorted((a, b), key=len)
            if len(short) >= 6 and long.startswith(short):
                return 'prefix'
            if min(len(a), len(b)) >= 10 and edit_distance(a, b) <= 2:
                return 'edit'
    return None


def lsf_fields(soup):
    fields = {}
    for item in soup.select('.movie-info-item'):
        label, value = item.find('strong'), item.find('span')
        if label and value:
            fields[label.get_text(' ', strip=True).rstrip(':').casefold()] = value.get_text(' ', strip=True)
    return fields


def lsf_date(value):
    found = re.fullmatch(r'(\d{2})/(\d{2})/(\d{4})', value or '')
    return date(int(found[3]), int(found[2]), int(found[1])) if found else None


def parse_near_lsf_language(html, movie, details=None):
    """A record whose title is near ours. It must still be this release: the listing year as its
    production, premiere or certificate (STLS) year, and a runtime within 2 minutes or, for an
    identical title, a premiere within a week of the listing's release date."""
    soup = BeautifulSoup(html, 'html.parser')
    heading = soup.find('h3')
    kind = heading and near_title(our_title_keys(movie), lsf_title_keys(heading.get_text(' ', strip=True)))
    if not kind:
        return None
    fields = lsf_fields(soup)
    year = movie['id'].split('/')[0]
    years = re.findall(r'\b(?:19|20)\d{2}\b', ' '.join(fields.get(key, '') for key in
                       ('production year', 'premiere date', 'tahun produksi', 'tanggal tayang')))
    certified = lsf_date(fields.get('tanggal terbit stls'))
    if year not in years and not (certified and str(certified.year) == year):
        return None
    duration = re.search(r'\d+', fields.get('duration', fields.get('durasi', '')))
    runtime = (details or {}).get('runtimeMinutes')
    premiere = lsf_date(fields.get('premiere date', fields.get('tanggal tayang')))
    try:
        release = date.fromisoformat((details or {}).get('sourceReleaseDate') or '')
    except ValueError:
        release = None
    same_runtime = bool(duration and runtime and abs(int(duration[0]) - runtime) <= NEAR_RUNTIME_MINUTES)
    same_premiere = bool(kind == 'exact' and premiere and release and abs((premiere - release).days) <= PREMIERE_DAYS)
    if not (same_runtime or same_premiere):
        return None
    reported = fields.get('language', fields.get('bahasa', ''))
    codes = language_codes(reported)
    return {'codes': codes, 'reportedLanguage': reported} if codes else None


def near_search_keywords(title, movie_id):
    """The usual keywords plus up to three more significant words from the title and slug:
    LSF stores "Henry’s First Dates", so "HENRYS" finds nothing but "First" does."""
    keywords = search_keywords(title)
    seen = {keyword.casefold() for keyword in keywords}
    extra = []
    for source in (title.replace('\u2019', "'").replace('\u2018', "'"), movie_id.split('/', 1)[-1].replace('-', ' ')):
        for word in re.findall(r'\w+', source):
            if len(word) >= 4 and word.casefold() not in SEARCH_STOP_WORDS and word.casefold() not in seen:
                seen.add(word.casefold())
                extra.append(word)
    return keywords + extra[:EXTRA_SEARCH_WORDS]


def near_lsf_language(movie, details, fetch_page):
    """Only after the exact match found nothing: one film whose title is near ours (see near_title)."""
    films, checked = {}, set()
    for keyword in near_search_keywords(movie['title'], movie['id']):
        for base in LSF_SEARCH:
            ours = our_title_keys(movie)
            near = [url for alt, url in search_lsf(fetch_page, base, keyword) if near_title(ours, lsf_title_keys(alt))]
            near = list(dict.fromkeys(near))
            if len(near) > MAX_CANDIDATES:
                continue
            for url in near:
                if url in checked:
                    continue
                checked.add(url)
                info = parse_near_lsf_language(fetch_page(url), movie, details)
                if info:
                    films.setdefault(lsf_film(url), []).append({**info, 'sourceName': 'LSF', 'sourceUrl': url})
        if films:
            break
    return merge_lsf_records(next(iter(films.values()))) if len(films) == 1 else None


def lsf_language(movie, details, fetch_page):
    """LSF's answer for this release, AMBIGUOUS, or None. Raises OSError/ValueError if LSF fails."""
    pages = {}

    def fetch_once(url):
        if url not in pages:
            pages[url] = fetch_page(url)
        return pages[url]

    strict = strict_lsf_language(movie, details, fetch_once)
    return strict if strict is not None else near_lsf_language(movie, details, fetch_once)


def is_open_data(info):
    return bool(info) and info.get('sourceName') in FALLBACK_SOURCES


def add_languages(movies, metadata=None, previous_movies=(), *, fetch_page=None, fetch_fallback=None, now=None,
                  retry_unknown=False):
    """Reuse LSF, JadwalNonton and distributor answers for a week. A movie without one is looked up
    again on every refresh (LSF posts its guide in batches), then in the fallbacks (CGV, Wikidata,
    Wikipedia). A fallback answer is shown until LSF lists the film; LSF is re-checked for it daily,
    the fallbacks weekly.

    Passing no fetch_page supports offline schedule fixtures without network calls; passing no
    fetch_fallback skips the fallbacks. Optional metadata failure never blocks a valid schedule refresh.
    retry_unknown also re-checks LSF for fallback answers less than a day old.
    """
    now = now or datetime.now(timezone.utc)
    checked_at = now.isoformat(timespec='seconds')
    previous = {movie['id']: movie for movie in previous_movies}

    def lookup(movie):
        """(info, ask open data?, the open-data answer to keep if nothing better is found)"""
        check = (metadata or {}).get(movie['id'], {})
        details = check.get('details', {})
        fallback = reviewed_language(movie, details)
        explicit = details.get('language')
        codes = language_codes(explicit)
        if codes:
            return {'status': 'verified', 'codes': codes, 'reportedLanguage': explicit,
                    'sourceName': 'JadwalNonton', 'sourceUrl': movie['url'],
                    'checkedAt': check.get('checkedAt') or checked_at}, False, None
        cached_movie = previous.get(movie['id'], {})
        cached = cached_movie.get('languageInfo')
        if not (cached and title_key(cached_movie.get('title', '')) == title_key(movie['title'])):
            cached = None
        keep = None
        if cached and cached.get('status') == 'verified':
            try:
                age = now - datetime.fromisoformat(cached['checkedAt'])
            except (KeyError, ValueError, TypeError):
                age = None
            if is_open_data(cached):
                keep = deepcopy(cached)
                if age is not None and timedelta(0) <= age < OPEN_DATA_RECHECK and not retry_unknown:
                    return keep, False, None
            elif age is not None and timedelta(0) <= age < timedelta(days=VERIFIED_DAYS):
                return deepcopy(cached), False, None
        if fetch_page is None:
            if fallback or cached:
                return deepcopy(fallback or cached), False, None
            return {'status': 'unknown', 'codes': [], 'checkedAt': checked_at}, False, None
        try:
            found = lsf_language(movie, details, fetch_page)
        except (OSError, ValueError):
            # Keep an older verified observation if its source temporarily fails.
            if cached and cached.get('status') == 'verified' and not is_open_data(cached):
                return deepcopy(cached), False, None
            if fallback:
                return fallback, False, None
            return {'status': 'unavailable', 'codes': [], 'checkedAt': checked_at}, True, keep
        if found and found is not AMBIGUOUS:
            return {**found, 'status': 'verified', 'checkedAt': checked_at}, False, None
        if fallback:
            return fallback, False, None
        return {'status': 'unknown', 'codes': [], 'checkedAt': checked_at}, True, keep

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(zip(movies, pool.map(lookup, movies.values())))
    # The fallbacks answer only for movies LSF has not listed; a kept answer is not looked up again
    # until LSF has been re-checked for it for a week.
    ask = {movie_id: movies[movie_id] for movie_id, (info, open_ok, keep) in results.items()
           if open_ok and fetch_fallback and not (keep and keep_is_recent(keep, now))}
    found = {}
    if ask:
        import fallback_languages   # imports this module's helpers; loaded only when needed
        first_seen = {movie_id: first_sighting(movie, previous.get(movie_id), now) for movie_id, movie in ask.items()}
        found = fallback_languages.find_languages(ask, metadata or {}, first_seen, fetch_fallback, now)
    for movie_id, (info, open_ok, keep) in results.items():
        movies[movie_id]['languageInfo'] = found.get(movie_id) or keep or info
    verified = sum(movie['languageInfo']['status'] == 'verified' for movie in movies.values())
    print(f'Film languages verified for {verified}/{len(movies)} movies', flush=True)


def first_sighting(movie, previous_movie, now):
    """The day this site first listed the movie (Bali time), or today for a new one."""
    for value in (movie.get('firstSeenAt'), (previous_movie or {}).get('firstSeenAt')):
        try:
            return datetime.fromisoformat(value).date()
        except (TypeError, ValueError):
            continue
    return now.astimezone(timezone(timedelta(hours=8))).date()


def keep_is_recent(info, now):
    try:
        return timedelta(0) <= now - datetime.fromisoformat(info['checkedAt']) < timedelta(days=VERIFIED_DAYS)
    except (KeyError, ValueError, TypeError):
        return False


if __name__ == '__main__':
    # Enrich an existing dated snapshot without claiming its schedules were refreshed.
    import argparse
    from refresh_showtimes import download_page, write_json
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--retry-unknown', action='store_true',
                        help='Also re-check LSF for movies whose language came from a fallback today')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    path = root / 'showtimes.json'
    snapshot = json.loads(path.read_text(encoding='utf-8'))
    history_path = root / 'tracking/history.json'
    history = json.loads(history_path.read_text(encoding='utf-8')) if history_path.exists() else {}
    metadata = {key: {'details': value.get('details', {}), 'checkedAt': value.get('detailsObservedAt')}
                for key, value in history.get('movies', {}).items()}
    movies = {movie['id']: movie for movie in snapshot['movies']}
    from fallback_languages import download_text
    add_languages(movies, metadata, deepcopy(snapshot['movies']), fetch_page=download_page,
                  fetch_fallback=download_text, retry_unknown=args.retry_unknown)
    write_json(path, snapshot)
