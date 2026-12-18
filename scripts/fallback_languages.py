"""Film language for movies Indonesia's LSF guide has not listed yet, in order: CGV Indonesia's own
movie pages, then Wikidata, then Wikipedia. Each is asked only for the movies the one before could
not answer. Any failure leaves a movie unknown and never blocks the schedule. No key or account.

A keyed TMDB step (its official API, with attribution) could be added after CGV; TMDB's website
terms forbid reading it with a bot, so the website is never used.
"""
import time
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

import cgv_languages
import open_film_languages

USER_AGENT = 'bali-cinema-map/1.0'
REQUEST_TIMEOUT_SECONDS = 20
SECONDS_BETWEEN_REQUESTS = 1.0      # per host
TIME_BUDGET_SECONDS = 90            # for all fallbacks in one refresh
_last_request = {}


def download_text(url, data=None):
    """GET (or POST form data) with a generic User-Agent, at most one request a second per host."""
    host = urlparse(url).netloc
    wait = SECONDS_BETWEEN_REQUESTS - (time.monotonic() - _last_request.get(host, float('-inf')))
    if wait > 0:
        time.sleep(wait)
    headers = {'User-Agent': USER_AGENT, 'Accept': 'application/sparql-results+json, application/json, text/html'}
    request = Request(url, data=urlencode(data).encode() if data else None, headers=headers)
    try:
        with urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
            return response.read().decode('utf-8', errors='replace')
    finally:
        _last_request[host] = time.monotonic()


def within_budget(fetch_text, seconds=TIME_BUDGET_SECONDS):
    deadline = time.monotonic() + seconds

    def fetch(url, data=None):
        if time.monotonic() > deadline:
            raise TimeoutError('film-language fallback time budget used up')
        return fetch_text(url, data) if data else fetch_text(url)
    return fetch


def find_languages(movies, metadata, first_seen, fetch_text, now):
    """{movie id: languageInfo} for the movies a fallback names a language for."""
    checked_at = now.isoformat(timespec='seconds')
    fetch = within_budget(fetch_text)
    runtimes = {movie_id: metadata.get(movie_id, {}).get('details', {}).get('runtimeMinutes') for movie_id in movies}
    steps = (('CGV', lambda pending: cgv_languages.find_languages(pending, first_seen, fetch, checked_at)),
             ('Wikidata/Wikipedia', lambda pending: open_film_languages.find_languages(pending, runtimes, fetch, checked_at)))
    found = {}
    for name, step in steps:
        pending = {movie_id: movie for movie_id, movie in movies.items() if movie_id not in found}
        if not pending:
            break
        try:
            found.update(step(pending))
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f'Film-language fallback {name} unavailable: {type(error).__name__}: {error}', flush=True)
    for movie_id, info in found.items():
        print(f'Film language for {movies[movie_id]["title"]}: {info["reportedLanguage"]} ({info["sourceName"]})', flush=True)
    return found
