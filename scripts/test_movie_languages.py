from copy import deepcopy
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
import unittest
from unittest.mock import Mock

from movie_languages import add_languages, find_lsf_candidates, language_codes, parse_lsf_language, reviewed_language

MOVIE = {'id': '2026/example', 'title': 'Example', 'url': 'https://jadwalnonton.com/film/2026/example/'}
NOW = datetime(2026, 10, 7, tzinfo=timezone.utc)
SOURCE = 'https://lsf.go.id/en/film/example/123'


def page(title='Example', year='2026', language='English', duration='100 menit'):
    fields = {'Production Year': year, 'Language': language, 'Duration': duration}
    return f'<h3>{title}</h3>' + ''.join(
        f'<div class="movie-info-item"><strong>{key}:</strong><span>{value}</span></div>'
        for key, value in fields.items())


def listing(title='Example', url=SOURCE):
    return f'<div class="movie-img"><img class="poster" alt="{title}"><a href="{url}"></a></div>'


POK_MOVIE = {'id': '2026/pok-ame-ame', 'title': 'POK AME AME', 'url': 'https://jadwalnonton.com/film/2026/pok-ame-ame/'}
POK_SOURCE = 'https://lsf.go.id/film/pok-ame-ame/875'
# Trimmed from the real LSF record (fetched 17 Dec 2026): produced 2025, no premiere
# date, certified 12/12/2025, in Bali cinemas in 2026 with JadwalNonton's 81 minutes.
POK_PAGE = '''<h3 class="movie-name align-self-center mb-0">
    Pok Ame Ame
</h3>
<div class="movie-info-item"><strong>Tanggal Terbit STLS:</strong><span>12/12/2025</span></div>
<div class="movie-info-item"><strong>Tahun Produksi:</strong><span>2025</span></div>
<div class="movie-info-item"><strong>Tanggal Tayang:</strong><span>-</span></div>
<div class="movie-info-item"><strong>Durasi:</strong><span>81 menit</span></div>
<div class="movie-info-item"><strong>Negara:</strong><span>Indonesia</span></div>
<div class="movie-info-item"><strong>Bahasa:</strong><span>Indonesia</span></div>'''


def pok_listing(url=POK_SOURCE):
    return ('<div class="movie-img"><img alt="" class="icon" src="https://lsf.go.id/storage/app/media/age-ratings/logo_R13.png"/>'
            f'<img alt="Pok Ame Ame" class="poster" src="https://lsf.go.id/poster.jpg"/><a class="movie-play" href="{url}"></a></div>')


def site(pages, default='<p>Search not found!</p>'):
    """Answers like LSF, by URL: the first key that the URL contains wins. Both of LSF's tables are
    searched, so a fake that only knows the call order would not do."""
    return Mock(side_effect=lambda url: next((html for part, html in pages.items() if part in url), default))


def lsf_site(search_results, detail=POK_PAGE):
    """Answers like LSF: the English guide has no record; the Indonesian one returns search_results."""
    return Mock(side_effect=lambda url: ('<p>Search not found!</p>' if '/en/' in url else search_results)
                if 'keyword=' in url else detail)


class LanguageParsingTests(unittest.TestCase):
    def test_explicit_languages_and_multilingual_labels(self):
        self.assertEqual(language_codes('English'), ['en'])
        self.assertEqual(language_codes('Bahasa Indonesia / Korea'), ['id', 'ko'])
        self.assertEqual(language_codes('English and Japanese'), ['en', 'ja'])
        self.assertEqual(language_codes('Jepang / Mandarin'), ['cmn', 'ja'])
        self.assertEqual(language_codes('Korea Selatan'), ['ko'])
        self.assertEqual(language_codes('Thai, French, Tamil'), ['fr', 'ta', 'th'])
        for value in (None, '-', 'United States', 'English subtitles', 'English / something unknown'):
            self.assertEqual(language_codes(value), [])

    def test_matches_full_title_and_safe_source_links(self):
        movie = {**MOVIE, 'title': 'Example: The Movie'}
        html = listing('EXAMPLE - The Movie') + listing('Example: The Movie', 'https://evil.example/film/123')
        self.assertEqual(find_lsf_candidates(html, movie), [SOURCE])
        self.assertEqual(find_lsf_candidates(listing('Example 2'), MOVIE), [])

    def test_checks_release_identity_and_uses_language_not_country(self):
        self.assertEqual(parse_lsf_language(page(), MOVIE, {'runtimeMinutes': 103})['codes'], ['en'])
        self.assertIsNone(parse_lsf_language(page(year='2002'), MOVIE))
        self.assertIsNone(parse_lsf_language(page(title='Example Returns'), MOVIE))
        self.assertIsNone(parse_lsf_language(page(duration='150 menit'), MOVIE, {'runtimeMinutes':100}))
        self.assertIsNone(parse_lsf_language(page(language='-').replace('Language', 'Country'), MOVIE))

    def test_indonesian_labels_and_rerelease_year(self):
        html = page(year='2019', language='Indonesia').replace('Production Year', 'Tahun Produksi').replace('Language', 'Bahasa')
        html += '<div class="movie-info-item"><strong>Tanggal Tayang:</strong><span>23/09/2026</span></div>'
        self.assertEqual(parse_lsf_language(html, MOVIE)['codes'], ['id'])

    def test_reviewed_title_alias_still_requires_release_year(self):
        movie = {**MOVIE, 'id':'2026/daniel-and-the-fiery-furnace', 'title':'Daniel and the Fiery Furnace'}
        self.assertEqual(parse_lsf_language(page(title='Daniel : The Fiery Furnace'), movie)['codes'], ['en'])
        self.assertIsNone(parse_lsf_language(page(title='Daniel : The Fiery Furnace', year='2013'), movie))

    def test_reviewed_korean_titles_match_without_accepting_unreviewed_sequels(self):
        movie = {**MOVIE, 'id':'2026/reawakened-man', 'title':'Reawakened Man'}
        self.assertEqual(parse_lsf_language(page(title='REAWAKENED MAN: THE RED', language='Korean'), movie)['codes'], ['ko'])
        self.assertIsNone(parse_lsf_language(page(title='REAWAKENED MAN: PART TWO', language='Korean'), movie))
        movie = {**MOVIE, 'id':'2026/wind-up-the-movie', 'title':'WIND UP: The Movie'}
        self.assertEqual(parse_lsf_language(page(title='WIND UP', language='Korea Selatan'), movie)['codes'], ['ko'])

    def test_rerelease_exception_is_bound_to_reviewed_source_and_runtime(self):
        movie = {**MOVIE, 'id':'2005/fullmetal-alchemist-the-movie-conqueror-of-shamballa',
                 'title':'Fullmetal Alchemist The Movie: Conqueror of Shamballa'}
        html = page(title=movie['title'], language='Jepang', duration='105 menit')
        source = 'https://lsf.go.id/film/fullmetal-alchemist-movie-conqueror-shamballa/1570'
        self.assertEqual(parse_lsf_language(html, movie, {'runtimeMinutes':105}, source)['codes'], ['ja'])
        for details, url in [({},source), ({'runtimeMinutes':150},source), ({'runtimeMinutes':105},source+'0')]:
            self.assertIsNone(parse_lsf_language(html, movie, details, url))

    def test_reviewed_distributor_language_has_identity_guards_and_provenance(self):
        movie = {**MOVIE, 'id':'2026/all-wishes-come-true', 'title':'All Wishes Come True!'}
        info = reviewed_language(movie, {'runtimeMinutes':144})
        self.assertEqual(info['codes'], ['cmn'])
        self.assertEqual(info['sourceName'], 'CMC Pictures')
        self.assertEqual(info['checkedAt'], '2026-10-07T02:34:08+00:00')
        self.assertIsNone(reviewed_language({**movie, 'title':'All Wishes Come True 2'}, {'runtimeMinutes':144}))
        self.assertIsNone(reviewed_language(movie, {'runtimeMinutes':90}))
        self.assertIsNone(reviewed_language(movie, {}))


class LanguageEnrichmentTests(unittest.TestCase):
    def enrich(self, fetch, previous=(), metadata=None):
        movies = {MOVIE['id']: deepcopy(MOVIE)}
        add_languages(movies, metadata, previous, fetch_page=fetch, now=NOW)
        return movies[MOVIE['id']]['languageInfo']

    def test_keeps_provenance_and_reuses_verified_cache_without_requests(self):
        fetch = site({'/en/film?keyword=': listing(), SOURCE: page()})
        info = self.enrich(fetch)
        self.assertEqual(info['codes'], ['en'])
        self.assertEqual(info['sourceUrl'], SOURCE)
        cached = {**MOVIE, 'languageInfo':info}
        no_network = Mock(side_effect=AssertionError('Cache should avoid network'))
        self.assertEqual(self.enrich(no_network, [cached]), info)
        no_network.assert_not_called()

    def test_missing_and_ambiguous_sources_remain_unknown(self):
        self.assertEqual(self.enrich(Mock(return_value='<p>No matching record</p>'))['status'], 'unknown')
        duplicate = listing() + listing(url='https://lsf.go.id/en/film/example/456')
        info = self.enrich(Mock(side_effect=[duplicate, page(), page()]))
        self.assertEqual(info['codes'], [])
        self.assertEqual(info['status'], 'unknown')

    def test_falls_back_to_indonesian_guide(self):
        source = 'https://lsf.go.id/film/example/123'
        info = self.enrich(Mock(side_effect=['<p>No English entry</p>', listing(url=source), page(language='Indonesia')]))
        self.assertEqual(info['codes'], ['id'])
        self.assertEqual(info['sourceUrl'], source)

    def test_search_retries_a_single_word_when_punctuation_hides_a_match(self):
        movie = {**MOVIE, 'id':'2026/ibu-bagaimana-aku-tanpamu', 'title':'Ibu Bagaimana Aku Tanpamu'}
        movies = {movie['id']: movie}
        fetch = site({'keyword=Ibu': '<p>No result</p>', '/en/film?keyword=Bagaimana': listing('Ibu, Bagaimana Aku Tanpamu?'),
                      SOURCE: page(title='Ibu, Bagaimana Aku Tanpamu?', language='Indonesia')})
        add_languages(movies, fetch_page=fetch, now=NOW)
        self.assertEqual(movie['languageInfo']['codes'], ['id'])
        self.assertIn('keyword=Bagaimana', fetch.call_args_list[2].args[0])

    def test_manual_retry_bypasses_unknown_cache_but_keeps_verified_cache(self):
        movies = {MOVIE['id']:deepcopy(MOVIE)}
        cached = {**MOVIE, 'languageInfo':{'status':'unknown','codes':[],'checkedAt':NOW.isoformat()}}
        fetch = site({'/en/film?keyword=': listing(), SOURCE: page(language='Japanese')})
        add_languages(movies, previous_movies=[cached], fetch_page=fetch, now=NOW, retry_unknown=True)
        self.assertEqual(movies[MOVIE['id']]['languageInfo']['codes'], ['ja'])
        no_network = Mock(side_effect=AssertionError('Verified cache must remain usable'))
        add_languages(movies, previous_movies=deepcopy(list(movies.values())), fetch_page=no_network, now=NOW, retry_unknown=True)
        no_network.assert_not_called()

    def test_distributor_fallback_does_not_claim_a_fresh_network_check(self):
        movie = {**MOVIE, 'id':'2026/all-wishes-come-true', 'title':'All Wishes Come True!'}
        movies = {movie['id']:movie}
        add_languages(movies, {movie['id']:{'details':{'runtimeMinutes':144}}},
                      fetch_page=Mock(side_effect=TimeoutError), now=NOW+timedelta(days=10))
        self.assertEqual(movie['languageInfo']['codes'], ['cmn'])
        self.assertEqual(movie['languageInfo']['checkedAt'], '2026-10-07T02:34:08+00:00')

    def test_failure_keeps_previous_verification_time(self):
        info = {'status':'verified', 'codes':['en'], 'sourceUrl':SOURCE, 'sourceName':'LSF',
                'checkedAt':(NOW-timedelta(days=10)).isoformat()}
        self.assertEqual(self.enrich(Mock(side_effect=TimeoutError), [{**MOVIE, 'languageInfo':info}]), info)
        self.assertEqual(self.enrich(Mock(side_effect=TimeoutError))['status'], 'unavailable')

    def test_explicit_schedule_metadata_takes_precedence_and_no_subtitle_guessing(self):
        metadata = {MOVIE['id']:{'status':'ok', 'details':{'language':'Korean','subtitles':'English'}}}
        info = self.enrich(Mock(side_effect=AssertionError('Unneeded lookup')), metadata=metadata)
        self.assertEqual(info['codes'], ['ko'])
        self.assertEqual(info['sourceName'], 'JadwalNonton')
        self.assertEqual(self.enrich(None, metadata={MOVIE['id']:{'details':{'subtitles':'English'}}})['codes'], [])


class PriorProductionYearTests(unittest.TestCase):
    def enrich(self, fetch, runtime=81):
        movies = {POK_MOVIE['id']: deepcopy(POK_MOVIE)}
        add_languages(movies, {POK_MOVIE['id']: {'details': {'runtimeMinutes': runtime}}}, fetch_page=fetch, now=NOW)
        return movies[POK_MOVIE['id']]['languageInfo']

    def test_sole_result_produced_the_year_before_is_verified(self):
        info = self.enrich(lsf_site(pok_listing()))
        self.assertEqual(info['status'], 'verified')
        self.assertEqual(info['codes'], ['id'])
        self.assertEqual(info['sourceUrl'], POK_SOURCE)

    def test_detail_check_stays_strict_unless_the_search_had_one_result(self):
        self.assertIsNone(parse_lsf_language(POK_PAGE, POK_MOVIE, {'runtimeMinutes': 81}, POK_SOURCE))
        self.assertEqual(parse_lsf_language(POK_PAGE, POK_MOVIE, {'runtimeMinutes': 81}, POK_SOURCE,
                                            allow_prior_year=True)['codes'], ['id'])

    def test_prior_year_needs_a_near_exact_runtime(self):
        for runtime in (84, 78, None):
            self.assertEqual(self.enrich(lsf_site(pok_listing()), runtime)['status'], 'unknown', runtime)

    def test_prior_year_is_not_accepted_when_the_search_finds_several_films(self):
        # The other same-titled record is an older film that no rule accepts, so only the
        # one-result guard stops the year-before record from being taken as this release.
        older_film = POK_PAGE.replace('<span>2025</span>', '<span>2019</span>').replace('81 menit', '95 menit')
        other = 'https://lsf.go.id/film/pok-ame-ame/999'
        fetch = Mock(side_effect=lambda url: ('<p>Search not found!</p>' if '/en/' in url else pok_listing() + pok_listing(other))
                     if 'keyword=' in url else older_film if url == other else POK_PAGE)
        self.assertEqual(self.enrich(fetch)['status'], 'unknown')

    def test_only_the_year_before_counts_and_no_other_year_may_be_listed(self):
        older = POK_PAGE.replace('<span>2025</span>', '<span>2024</span>')
        premiered = POK_PAGE.replace('<span>-</span>', '<span>15/03/2023</span>')
        for html in (older, premiered):
            self.assertIsNone(parse_lsf_language(html, POK_MOVIE, {'runtimeMinutes': 81}, POK_SOURCE, allow_prior_year=True))


# Real LSF pages for movies the matcher used to miss (fetched 18 Dec 2026), trimmed to the film
# cards and record fields the parsers read. Every page the lookup asks for must be recorded here.
LSF_CASES = json.loads((Path(__file__).parent / 'fixtures/lsf_language_cases.json').read_text(encoding='utf-8'))


def recorded_lsf(url):
    if url not in LSF_CASES['pages']:
        raise OSError(f'not recorded: {url}')
    return LSF_CASES['pages'][url]


class LsfNearMatchTests(unittest.TestCase):
    """Films LSF had while they were showing, under a slightly different title or release detail."""

    def lookup(self, movie_id, fetch=recorded_lsf, **overrides):
        case = LSF_CASES['movies'][movie_id]
        movie = {**case['movie'], **overrides.pop('movie', {})}
        details = {**case['details'], **overrides}
        movies = {movie['id']: movie}
        add_languages(movies, {movie['id']: {'details': details}}, fetch_page=fetch, now=NOW)
        return movies[movie['id']]['languageInfo']

    def assertVerified(self, info, codes, source):
        self.assertEqual((info['status'], info['codes'], info.get('sourceUrl')), ('verified', codes, source))

    def test_lsf_titles_with_an_english_title_or_aka_or_one_letter_off(self):
        self.assertVerified(self.lookup('2026/blue-lock'), ['ja'], 'https://lsf.go.id/en/film/blue-lock-aka-buru-rokku/1499')
        self.assertVerified(self.lookup('2026/empat-musim-pertiwi'), ['id'],
                            'https://lsf.go.id/en/film/empat-musim-pertiwi-four-seasons-java/1537')
        self.assertVerified(self.lookup('2026/harusnya-horor'), ['id'], 'https://lsf.go.id/film/harusnya-horror/1302')

    def test_cinema_edition_suffix_is_not_part_of_the_certified_title(self):
        self.assertVerified(self.lookup('2026/look-back-live-action'), ['ja'], 'https://lsf.go.id/en/film/look-back/1638')
        self.assertVerified(self.lookup('2026/ramayana-directors-cut'), ['hi'], 'https://lsf.go.id/en/film/ramayana-rise-legend/1659')

    def test_more_search_words_find_a_title_lsf_spells_with_a_curly_apostrophe(self):
        fetch = Mock(side_effect=recorded_lsf)
        self.assertVerified(self.lookup('2026/henrys-first-date', fetch), ['th'], 'https://lsf.go.id/en/film/henrys-first-dates/1615')
        self.assertTrue(any('keyword=FIRST' in call.args[0] for call in fetch.call_args_list))

    def test_certificate_year_counts_for_a_film_produced_two_years_earlier(self):
        self.assertVerified(self.lookup('2026/dendam-arwah-penari'), ['id'], 'https://lsf.go.id/film/dendam-arwah-penari/1089')

    def test_premiere_date_stands_in_when_the_listed_runtime_differs(self):
        # JadwalNonton lists 102 minutes, LSF 121; both give 5 November as the premiere.
        self.assertVerified(self.lookup('2026/gak-ada-matinya'), ['id'], 'https://lsf.go.id/en/film/gak-ada-matinya/1648')
        self.assertEqual(self.lookup('2026/gak-ada-matinya', sourceReleaseDate='2026-12-20')['status'], 'unknown')

    def test_both_tables_are_read_and_different_languages_are_both_listed(self):
        info = self.lookup('2026/fjord')
        self.assertVerified(info, ['en', 'no'], 'https://lsf.go.id/en/film/fjord/1750')
        self.assertEqual(info['reportedLanguage'], 'Norwegian / Inggris')

    def test_near_match_still_needs_this_release(self):
        # Other search words LSF was not asked for while recording count as a failed source: no language either way.
        for info in (self.lookup('2026/blue-lock', runtimeMinutes=140), self.lookup('2026/blue-lock', movie={'id': '2024/blue-lock'})):
            self.assertEqual(info['codes'], [])
            self.assertNotEqual(info['status'], 'verified')

    def test_near_match_never_crosses_a_sequel_number(self):
        from movie_languages import near_title, our_title_keys, lsf_title_keys
        self.assertIsNone(near_title({'theropecurse4kuntilanak'}, {'theropecurse3kuntilanak'}))
        self.assertIsNone(near_title(our_title_keys({'id': '2026/dune-part-two', 'title': 'DUNE: PART TWO (REISSUE)'}),
                                     lsf_title_keys('Dune: Part Three')))
        self.assertIsNone(near_title(our_title_keys({'id': '2026/avengers-doomsday', 'title': 'Avengers: Doomsday'}),
                                     lsf_title_keys('AVENGERS ENDGAME: ENCORE')))

    def test_a_full_results_page_continues_on_page_two(self):
        others = ''.join(listing(f'Other Film {n}', f'https://lsf.go.id/en/film/other-film-{n}/{n}') for n in range(20))
        fetch = site({'keyword=Example&page=2': listing(), '/en/film?keyword=Example': others, SOURCE: page()})
        movies = {MOVIE['id']: deepcopy(MOVIE)}
        add_languages(movies, fetch_page=fetch, now=NOW)
        self.assertEqual((movies[MOVIE['id']]['languageInfo']['status'], movies[MOVIE['id']]['languageInfo'].get('sourceUrl')),
                         ('verified', SOURCE))

    def test_a_movie_without_a_language_is_looked_up_again_on_the_next_refresh(self):
        # LSF posts its guide in batches; waiting a day after each miss cost up to a day.
        cached = {**MOVIE, 'languageInfo': {'status': 'unknown', 'codes': [], 'checkedAt': (NOW - timedelta(hours=1)).isoformat()}}
        movies = {MOVIE['id']: deepcopy(MOVIE)}
        add_languages(movies, previous_movies=[cached], fetch_page=site({'/en/film?keyword=': listing(), SOURCE: page()}), now=NOW)
        self.assertEqual(movies[MOVIE['id']]['languageInfo']['codes'], ['en'])


if __name__ == '__main__':
    unittest.main()
