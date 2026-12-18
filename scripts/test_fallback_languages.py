"""Fallbacks for films LSF has not listed: CGV first, then Wikidata, then Wikipedia.
Built from real responses (fetched 18 Dec 2026), trimmed to the records the parsers read."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import unittest
from unittest.mock import Mock
from urllib.parse import parse_qs, urlparse

import cgv_languages
import open_film_languages
from movie_languages import add_languages

FIXTURES = Path(__file__).parent / 'fixtures'
CGV = json.loads((FIXTURES / 'cgv_language_cases.json').read_text(encoding='utf-8'))
OPEN = json.loads((FIXTURES / 'open_language_cases.json').read_text(encoding='utf-8'))
NOW = datetime(2026, 12, 18, 6, 0, tzinfo=timezone.utc)
LSF_NOT_LISTED = Mock(return_value='<p>Search not found!</p>')
AVENGERS = {'id': '2026/avengers-doomsday', 'title': 'Avengers: Doomsday', 'firstSeenAt': '2026-12-16T07:20:00+08:00',
            'url': 'https://jadwalnonton.com/film/2026/avengers-doomsday/'}


def movie(movie_id, title, first_seen):
    return {'id': movie_id, 'title': title, 'url': f'https://jadwalnonton.com/film/{movie_id}/', 'firstSeenAt': first_seen}


def cgv_site(cgv_list):
    """CGV's list page and the info pages that were recorded; anything else fails like a network error."""
    def fetch(url, data=None):
        if url == cgv_languages.CGV_LIST:
            return CGV['lists'][cgv_list]
        found = re.fullmatch(r'https://www\.cgv\.id/en/movies/info/(\d+)', url)
        if found and found[1] in CGV['info']:
            return CGV['info'][found[1]]
        raise OSError(f'not recorded: {url}')
    return fetch


def open_data(url, data=None):
    """Recorded Wikidata and Wikipedia answers, narrowed to what each request asks for."""
    if url == open_film_languages.SPARQL:
        language = re.search(r'mwapi:language "(\w+)"', data['query'])[1]
        titles = set(json.loads('[' + ','.join(re.findall(r'"(?:[^"\\]|\\.)*"', data['query'].split('VALUES ?q {', 1)[1].split('}', 1)[0])) + ']'))
        recorded = [r for r in OPEN['responses'] if r['url'] == url and f'mwapi:language "{language}"' in r['data']['query']]
        if not recorded:
            raise OSError('not recorded')
        rows = [row for row in recorded[0]['body']['rows'] if row['q'] in titles]
        return json.dumps({'results': {'bindings': [{k: {'value': v} for k, v in row.items()} for row in rows]}})
    host = urlparse(url).netloc
    wanted = set(parse_qs(urlparse(url).query)['titles'][0].split('|'))
    for response in OPEN['responses']:
        if urlparse(response['url']).netloc == host:
            body = deepcopy(response['body'])
            body['query']['pages'] = [page for page in body['query']['pages'] if page['title'] in wanted]
            return json.dumps(body)
    raise OSError(f'not recorded: {url}')


def sources(cgv_list):
    cgv = cgv_site(cgv_list)
    return Mock(side_effect=lambda url, data=None: cgv(url) if 'cgv.id' in url else open_data(url, data))


def enrich(movies, fetch_fallback, previous=(), runtimes=None, fetch_page=LSF_NOT_LISTED, now=NOW):
    movies = {m['id']: deepcopy(m) for m in movies}
    metadata = {movie_id: {'details': {'runtimeMinutes': runtime}} for movie_id, runtime in (runtimes or {}).items()}
    add_languages(movies, metadata, previous, fetch_page=fetch_page, fetch_fallback=fetch_fallback, now=now)
    return {movie_id: m['languageInfo'] for movie_id, m in movies.items()}


class CgvTests(unittest.TestCase):
    def test_cgv_names_avengers_doomsday_english_while_lsf_has_not_listed_it(self):
        fetch = sources('2026-12-18')
        info = enrich([AVENGERS], fetch, runtimes={AVENGERS['id']: 165})[AVENGERS['id']]
        self.assertEqual((info['status'], info['codes'], info['sourceName']), ('verified', ['en'], 'CGV'))
        self.assertEqual(info['sourceUrl'], 'https://www.cgv.id/en/movies/info/26082500')
        self.assertNotIn('subtitle', json.dumps(info).casefold(), 'CGV subtitles vary by CGV listing: never published')
        self.assertFalse(any('wikidata' in call.args[0] for call in fetch.call_args_list), 'CGV answered first')

    def test_cgv_editions_are_the_same_film_and_runtime_is_not_compared(self):
        # JadwalNonton says 165 minutes; CGV, XXI and Denpasar Cineplex all say 150.
        films = cgv_languages.movie_list(CGV['lists']['2026-12-18'])
        found = cgv_languages.matching_films(AVENGERS, films, datetime(2026, 12, 16).date())
        self.assertEqual([film['id'] for film in found], ['26082500', '26082800', '26083200'])
        self.assertEqual(cgv_languages.cgv_title_key('FS: AVENGERS: DOOMSDAY (INFINITY VISION)'),
                         cgv_languages.cgv_title_key('Avengers: Doomsday'))
        self.assertEqual(cgv_languages.cgv_title_key('KIFF 2026: THE INTERN'), 'theintern')

    def test_cgv_opening_must_be_within_45_days_of_our_first_sighting(self):
        early = {**AVENGERS, 'firstSeenAt': '2026-10-01T07:20:00+08:00'}
        fetch = Mock(side_effect=lambda url, data=None: cgv_site('2026-12-18')(url) if 'cgv.id' in url else (_ for _ in ()).throw(OSError('offline')))
        self.assertEqual(enrich([early], fetch)[AVENGERS['id']]['status'], 'unknown')

    def test_cgv_matches_a_title_jadwalnonton_cut_short(self):
        bts = movie('2026/bts-world-tour-arirang-in-buenos-aires-live-vie', 'BTS WORLD TOUR `ARIRANG` IN BUENOS AIRES: LIVE VIE',
                    '2026-10-25T07:20:00+08:00')
        info = enrich([bts], sources('autumn'))[bts['id']]
        self.assertEqual((info['codes'], info['sourceUrl']), (['ko'], 'https://www.cgv.id/en/movies/info/26045300'))

    def test_cgv_records_that_disagree_name_no_language(self):
        # CGV lists THE INTERN as Korean and its KIFF 2026 screening as English: nothing is claimed.
        intern = movie('2026/the-intern-2', 'The Intern', '2026-10-30T07:20:00+08:00')
        offline = Mock(side_effect=lambda url, data=None: cgv_site('autumn')(url) if 'cgv.id' in url else (_ for _ in ()).throw(OSError('offline')))
        info = enrich([intern], offline)[intern['id']]
        self.assertEqual((info['status'], info['codes']), ('unknown', []))
        read = {call.args[0] for call in offline.call_args_list}
        self.assertTrue({cgv_languages.CGV_INFO.format('26071100'), cgv_languages.CGV_INFO.format('26078900')} <= read)

    def test_cgv_indian_and_other_are_not_languages(self):
        ramayana = movie('2026/ramayana-directors-cut', "RAMAYANA - DIRECTOR'S CUT", '2026-11-11T07:20:00+08:00')
        self.assertEqual(cgv_languages.find_languages({ramayana['id']: ramayana}, {ramayana['id']: datetime(2026, 11, 11).date()},
                                                      cgv_site('autumn'), NOW.isoformat()), {})

    def test_cgv_failure_leaves_the_movie_for_the_next_source(self):
        broken = Mock(side_effect=lambda url, data=None: '<html>redesigned</html>' if 'cgv.id' in url else open_data(url, data))
        info = enrich([AVENGERS], broken)[AVENGERS['id']]
        self.assertEqual((info['codes'], info['sourceName']), (['en'], 'Wikidata'))


class OpenDataTests(unittest.TestCase):
    def lookup(self, movie_id):
        case = OPEN['movies'][movie_id]
        no_cgv = Mock(side_effect=lambda url, data=None: CGV['lists']['autumn'] if url == cgv_languages.CGV_LIST else open_data(url, data))
        return enrich([{**case, 'firstSeenAt': '2026-12-01T07:20:00+08:00'}], no_cgv, runtimes={movie_id: case['runtimeMinutes']})[movie_id]

    def test_wikidata_names_the_original_language_when_cgv_has_no_record(self):
        info = self.lookup('2026/avengers-doomsday')
        self.assertEqual((info['codes'], info['sourceName'], info['sourceUrl']),
                         (['en'], 'Wikidata', 'https://www.wikidata.org/wiki/Q113244839'))

    def test_wikidata_lists_every_original_language(self):
        info = self.lookup('2026/naza')
        self.assertEqual((info['codes'], info['reportedLanguage']), (['en', 'he'], 'English, Hebrew'))

    def test_wikipedia_answers_for_films_wikidata_has_no_release_date_for(self):
        info = self.lookup('2026/you-like-a-star')
        self.assertEqual((info['codes'], info['sourceName'], info['sourceUrl']),
                         (['ja'], 'Wikipedia', 'https://en.wikipedia.org/wiki/You,_Like_a_Star'))
        info = self.lookup('2026/empat-musim-pertiwi')
        self.assertEqual((info['codes'], info['sourceUrl']), (['id', 'jv'], 'https://en.wikipedia.org/wiki/Four_Seasons_in_Java'))

    def test_a_same_titled_film_from_another_year_is_not_used(self):
        # Another "Final Interview" (English, no runtime) misled a film database; this one is Korean, like LSF says.
        info = self.lookup('2026/final-interview')
        self.assertEqual((info['codes'], info['sourceName']), (['ko'], 'Wikipedia'))

    def test_runtime_must_be_within_15_minutes_when_both_are_known(self):
        movie_2026 = {'id': '2026/x', 'title': 'X'}
        self.assertTrue(open_film_languages.release_ok(movie_2026, {2026}, {150}, 165))
        self.assertFalse(open_film_languages.release_ok(movie_2026, {2026}, {150}, 166))
        self.assertTrue(open_film_languages.release_ok(movie_2026, {2025}, set(), 166))
        self.assertFalse(open_film_languages.release_ok(movie_2026, {2024}, set(), None))
        self.assertTrue(open_film_languages.release_ok({'id': '2026/x', 'title': 'X (Reissue)'}, {2024}, set(), None))

    def test_any_language_that_cannot_be_read_claims_nothing(self):
        item = {'languages': {'Q1': {'iso1': 'en', 'langLabel': 'English'}, 'Q2': {'langLabel': 'Klingon'}}}
        self.assertEqual(open_film_languages.wikidata_codes(item), [])
        self.assertEqual(open_film_languages.wikidata_codes({'languages': {'Q727694': {'iso3': 'cmn', 'langLabel': 'Standard Chinese'}}}), ['cmn'])


class FallbackPolicyTests(unittest.TestCase):
    def test_lsf_is_asked_first_and_beats_every_fallback(self):
        lsf = Mock(side_effect=lambda url: ('<div class="movie-img"><img class="poster" alt="Avengers: Doomsday">'
                                            '<a href="https://lsf.go.id/en/film/avengers-doomsday/1800"></a></div>') if 'keyword=' in url and '/en/' in url
                   else '<p>Search not found!</p>' if 'keyword=' in url
                   else '<h3>Avengers: Doomsday</h3><div class="movie-info-item"><strong>Production Year:</strong><span>2026</span></div>'
                        '<div class="movie-info-item"><strong>Language:</strong><span>English</span></div>')
        never = Mock(side_effect=AssertionError('LSF answered'))
        info = enrich([AVENGERS], never, fetch_page=lsf)[AVENGERS['id']]
        self.assertEqual((info['codes'], info['sourceName']), (['en'], 'LSF'))
        never.assert_not_called()

    def test_a_failing_fallback_never_blocks_the_refresh(self):
        info = enrich([AVENGERS], Mock(side_effect=OSError('offline')))[AVENGERS['id']]
        self.assertEqual((info['status'], info['codes']), ('unknown', []))

    def test_a_fallback_answer_is_shown_until_lsf_lists_the_film(self):
        cgv_info = {'status': 'verified', 'codes': ['en'], 'reportedLanguage': 'English', 'sourceName': 'CGV',
                    'sourceUrl': 'https://www.cgv.id/en/movies/info/26082500'}
        def previous(age):
            return [{**AVENGERS, 'languageInfo': {**cgv_info, 'checkedAt': (NOW - age).isoformat()}}]
        no_network = Mock(side_effect=AssertionError('reused without a request'))
        self.assertEqual(enrich([AVENGERS], no_network, previous(timedelta(hours=2)), fetch_page=no_network)[AVENGERS['id']]['sourceName'], 'CGV')
        # After a day LSF is checked again; still not listed, so the CGV answer stays without asking CGV again.
        lsf = Mock(return_value='<p>Search not found!</p>')
        info = enrich([AVENGERS], no_network, previous(timedelta(days=2)), fetch_page=lsf)[AVENGERS['id']]
        self.assertEqual((info['sourceName'], info['checkedAt']), ('CGV', (NOW - timedelta(days=2)).isoformat()))
        lsf.assert_called()
        # After a week the fallbacks are asked again too.
        fetch = sources('2026-12-18')
        info = enrich([AVENGERS], fetch, previous(timedelta(days=8)))[AVENGERS['id']]
        self.assertEqual((info['sourceName'], info['checkedAt']), ('CGV', NOW.isoformat(timespec='seconds')))
        fetch.assert_called()


if __name__ == '__main__':
    unittest.main()
