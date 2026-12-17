from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import unittest

import refresh_showtimes
from refresh_showtimes import parse_schedule, parse_trailer, add_trailers, refresh
from unittest.mock import patch


class ScheduleParsingTests(unittest.TestCase):
    def page(self, groups, date='20261005'):
        return f'''<div id="tabc_sched">
          <div id="tgl_ftab"><li class="active"><a data-ref="schedule?date={date}">Date</a></li></div>
          <div class="thealist"><div class="item"><div class="sched_desc">
          <h2><a href="https://jadwalnonton.com/film/2026/example/">Example</a></h2>
          {groups}</div></div><div class="item">Advertising</div></div></div>'''

    def parse(self, html):
        return parse_schedule(html, {'id': 'example-cinema'}, '2026-10-05')

    def test_preserves_each_formats_price_and_times(self):
        html = self.page('''<span class="showgroup">Regular 2D</span>
          <span class="htm">Tiket Rp 25.000</span><ul class="usch"><li>12:00</li><li>17:00</li></ul>
          <span class="showgroup">VIP 2D</span><span class="htm">Tiket Rp 100.000</span>
          <ul class="usch"><li>19:00</li></ul>''')
        movies, offers = self.parse(html)
        self.assertEqual(list(movies), ['2026/example'])
        self.assertEqual([(o['format'], o['price'], o['times']) for o in offers],
                         [('Regular 2D', 25000, ['12:00', '17:00']), ('VIP 2D', 100000, ['19:00'])])

    def test_does_not_borrow_price_from_next_format(self):
        html = self.page('''<span class="showgroup">Regular 2D</span><ul class="usch"><li>12:00</li></ul>
          <span class="showgroup">Premiere</span><span class="htm">Tiket Rp 100.000</span>
          <ul class="usch"><li>19:00</li></ul>''')
        _, offers = self.parse(html)
        self.assertIsNone(offers[0]['price'])
        self.assertEqual(offers[1]['price'], 100000)

    def test_rejects_outdated_source(self):
        with self.assertRaisesRegex(ValueError, 'Schedule date'):
            self.parse(self.page('', date='20261004'))

    def test_rejects_broken_schedule_instead_of_silently_dropping_movie(self):
        with self.assertRaisesRegex(ValueError, 'Showtimes missing'):
            self.parse(self.page('<span class="showgroup">Regular 2D</span>'))


class TrailerParsingTests(unittest.TestCase):
    def test_uses_source_trailer_and_ignores_other_embeds(self):
        html = '''<iframe src="https://www.youtube.com/embed/ABCDEFGHIJK"></iframe>
          <iframe class="vtrail" src="https://www.youtube.com/embed/vMZO8caQu1M?rel=0"></iframe>'''
        self.assertEqual(parse_trailer(html), 'vMZO8caQu1M')

    def test_rejects_untrusted_hosts_and_malformed_video_ids(self):
        for src in ('https://youtube.com.evil.example/embed/vMZO8caQu1M',
                    'https://evil.example/embed/vMZO8caQu1M',
                    'https://www.youtube.com/embed/too-short',
                    'https://www.youtube.com/embed/vMZO8caQu1M/other'):
            with self.subTest(src=src):
                self.assertIsNone(parse_trailer(f'<iframe class="vtrail" src="{src}"></iframe>'))

    def test_missing_or_failed_trailer_does_not_remove_movie(self):
        movies = {'2026/example': {'id': '2026/example', 'title': 'Example', 'url': 'https://jadwalnonton.com/film/2026/example/'}}
        with patch('refresh_showtimes.download_page', side_effect=TimeoutError):
            add_trailers(movies)
        self.assertEqual(len(movies), 1)
        self.assertNotIn('trailerYouTubeId', movies['2026/example'])
        self.assertIsNone(parse_trailer('<p>No trailer available</p>'))


def cinema_page(cinema_url, day, films):
    """Trimmed from a real JadwalNonton tomorrow page (Lippo Plaza Sunset, 18 Dec 2026)."""
    stamp = day.replace('-', '')
    items = ''.join(f'''<div class="item"><div class="rowl clearfix"><div class="col-sm-10 sched_desc">
      <h2><a href="https://jadwalnonton.com/film/2026/{slug}/">{title}</a><span class="right rating blue">13+</span></h2>
      <span class="showgroup" style="font-weight:bold;">REGULAR 2D</span><span class="htm"><i class="icon-ticket"></i>Tiket Rp 30.000</span>
      <ul class="usch" data-id="1"><li class="active">18:15</li><li class="active">21:20</li></ul></div></div></div>'''
                    for slug, title in films)
    return f'''<div class="mtom20 concon" id="tabc_sched"><div class="theafilter"><div class="filterlist" id="tgl_ftab">
      <ul class="ctlist"><li class="active"><a data-ref="{cinema_url}?date={stamp}" href="#">Day</a></li></ul></div></div>
      <div class="thealist mvx">{items}</div></div>'''


class FixedBaliClock(datetime):
    """00:30 WITA on 18 Dec 2026 is still 17 Dec in UTC: the Bali date must win."""
    @classmethod
    def now(cls, tz=None):
        return datetime(2026, 12, 17, 16, 30, tzinfo=timezone.utc).astimezone(tz or timezone.utc)


class TomorrowListingTests(unittest.TestCase):
    TODAY_FILM = ('claude-test-today', 'CLAUDE-TEST Today Film')
    PRESALE_FILM = ('claude-test-presale', 'CLAUDE-TEST Presale Film')

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.cinemas = [{'id': name, 'name': name.title(), 'scheduleUrl': f'https://jadwalnonton.com/bioskop/di-bali/{name}-bali.html'}
                        for name in ('claude-test-one', 'claude-test-two')]
        (self.root / 'cinemas.json').write_text(json.dumps({'cinemas': self.cinemas}), encoding='utf-8')
        self.requests = []

    def source(self, tomorrow=None):
        """Network stand-in: today's page without a date, tomorrow's with one; film and language pages fail."""
        def download(url, timeout=35):
            self.requests.append(url)
            cinema = next((c for c in self.cinemas if url.split('?', 1)[0] == c['scheduleUrl']), None)
            if cinema is None:
                raise OSError('film and language pages are optional')
            if '?date=' not in url:
                return cinema_page(cinema['scheduleUrl'], '2026-12-18', [self.TODAY_FILM])
            return (tomorrow or self.presale)(cinema, url)
        return download

    def presale(self, cinema, url):
        day = url.rsplit('=', 1)[1]
        return cinema_page(cinema['scheduleUrl'], f'{day[:4]}-{day[4:6]}-{day[6:]}', [self.PRESALE_FILM])

    def run_refresh(self, tomorrow=None):
        with patch('refresh_showtimes.datetime', FixedBaliClock), \
             patch('refresh_showtimes.download_page', side_effect=self.source(tomorrow)), \
             patch('builtins.print'):
            return refresh(root=self.root)

    def read(self, name):
        return json.loads((self.root / name).read_text(encoding='utf-8'))

    def assert_today_intact(self):
        today = self.read('showtimes.json')
        self.assertEqual(today['date'], '2026-12-18')
        self.assertEqual([(s['cinemaId'], s['movieId'], s['times']) for s in today['screenings']],
                         [(c['id'], '2026/claude-test-today', ['18:15', '21:20']) for c in self.cinemas])
        self.assertEqual(self.read('tracking/latest.json')['status'], 'success')
        return today

    def test_tomorrow_pages_are_requested_with_the_bali_date_plus_one(self):
        self.assertTrue(self.run_refresh())
        dated = [url for url in self.requests if '?date=' in url]
        # 16:30 UTC on 17 Dec is 00:30 WITA on 18 Dec, so tomorrow is 19 Dec, not 18 Dec.
        self.assertEqual(dated, [c['scheduleUrl'] + '?date=20261219' for c in self.cinemas])
        listing = self.read('showtimes-next.json')
        self.assertEqual(listing['date'], '2026-12-19')
        self.assertEqual({s['movieId'] for s in listing['screenings']}, {'2026/claude-test-presale'})
        self.assertEqual([m['id'] for m in listing['movies']], ['2026/claude-test-presale'])
        self.assertEqual(self.assert_today_intact()['next'],
                         {'date': '2026-12-19', 'movieIds': ['2026/claude-test-presale'], 'screeningCount': 2})

    def test_failing_tomorrow_requests_leave_today_intact(self):
        def offline(cinema, url):
            raise TimeoutError('tomorrow page timed out')
        self.assertTrue(self.run_refresh(offline))
        self.assertEqual(self.assert_today_intact()['next'], {'date': '2026-12-19', 'movieIds': [], 'screeningCount': 0})
        self.assertEqual(self.read('showtimes-next.json')['screenings'], [])
        checks = self.read('tracking/latest.json')['nextDay']['checks']
        self.assertEqual({(c['status'], c['reason']) for c in checks}, {('error', 'fetch_failed')})

    def test_a_crash_in_the_tomorrow_step_still_publishes_today(self):
        with patch('refresh_showtimes.fetch_next_day', side_effect=RuntimeError('unexpected')):
            self.assertTrue(self.run_refresh())
        self.assertNotIn('next', self.assert_today_intact())
        self.assertFalse((self.root / 'showtimes-next.json').exists())

    def test_cinema_that_only_publishes_today_is_skipped_quietly(self):
        def denpasar_style(cinema, url):
            if cinema['id'] == 'claude-test-two':  # Ignores ?date= and serves today's page.
                return cinema_page(cinema['scheduleUrl'], '2026-12-18', [self.TODAY_FILM])
            return self.presale(cinema, url)
        self.assertTrue(self.run_refresh(denpasar_style))
        self.assert_today_intact()
        listing = self.read('showtimes-next.json')
        self.assertEqual([s['cinemaId'] for s in listing['screenings']], ['claude-test-one'])
        checks = {c['cinemaId']: c for c in self.read('tracking/latest.json')['nextDay']['checks']}
        self.assertEqual((checks['claude-test-two']['status'], checks['claude-test-two']['reason']), ('skipped', 'outdated_schedule'))
        self.assertEqual(checks['claude-test-one']['status'], 'ok')

    def test_reuses_only_verified_language_and_known_trailer(self):
        verified = {'status': 'verified', 'codes': ['en'], 'reportedLanguage': 'English'}
        known = {'2026/claude-test-today': {'trailerYouTubeId': 'ABCDEFGHIJK', 'languageInfo': verified},
                 '2026/claude-test-presale': {'languageInfo': {'status': 'unknown', 'codes': []}}}
        listing, _ = refresh_showtimes.fetch_next_day(
            self.cinemas[:1], '2026-12-19', known,
            fetch=lambda url: cinema_page(self.cinemas[0]['scheduleUrl'], '2026-12-19', [self.TODAY_FILM, self.PRESALE_FILM]))
        movies = {m['id']: m for m in listing['movies']}
        self.assertEqual(movies['2026/claude-test-today']['languageInfo'], verified)
        self.assertEqual(movies['2026/claude-test-today']['trailerYouTubeId'], 'ABCDEFGHIJK')
        self.assertEqual(set(movies['2026/claude-test-presale']), {'id', 'title', 'url'})


if __name__ == '__main__':
    unittest.main()
