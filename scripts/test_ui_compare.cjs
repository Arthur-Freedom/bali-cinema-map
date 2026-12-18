'use strict';
// A movie's page (Island, 18 Dec 2026; it replaces Compare): one notice about the saved day, honest language
// wording, "movie" and "cinema" in every visible string, and touch-sized controls.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');

const utils = K.U;
const css = K.read('style.css');
const today = K.json('showtimes.json');
const DUNE = '2026/dune-messiah';
const rule = selector => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf('}', at)); };
const notices = view => K.byClass(view, 'notice');
// A control's tap box: its drawn height plus the invisible ring (::after with a negative inset) around it.
function tapHeight(selector) {
  const drawn = Number((rule(selector).match(/min-height: (\d+)px/) || [])[1] || (/min-height: var\(--touch\)/.test(rule(selector)) ? 44 : 0));
  const at = css.indexOf(`\n${selector}::after {`);
  const ring = at < 0 ? 0 : (css.slice(at, css.indexOf('}', at)).match(/inset: -(\d+)px/) || [])[1];
  return drawn + 2 * Number(ring || 0);
}
// The saved schedule as it is after midnight: yesterday's day, with today's early listings announced.
const afterMidnight = () => K.realData({today:{...today, date:'2026-12-17', next:{...today.next, date:'2026-12-18'}}, nextDay:null});
// One movie with a language reported by a given source.
function withLanguage(languageInfo, id = DUNE) {
  return K.realData({today:{...today, movies:today.movies.map(movie => (movie.id === id ? {...movie, title:'CLAUDE-TEST Avengers', languageInfo} : movie))}});
}

test('the saved-day notice: yesterday says so plainly, today only once every session has started', () => {
  const {scheduleNotice} = utils;
  assert.equal(scheduleNotice('2026-12-17', '2026-12-17'), '', 'today with sessions to come: no notice');
  assert.equal(scheduleNotice('2026-12-17', '2026-12-17', {allStarted:true, subject:' for this movie'}),
    'All of today’s sessions for this movie have started. Tomorrow’s listings usually arrive around 07:17 WITA.');
  for (const allStarted of [true, false]) {
    assert.equal(scheduleNotice('2026-12-17', '2026-12-18', {allStarted}),
      'These are yesterday’s listings (17 Dec). Today’s usually arrive around 07:17 WITA.', 'after midnight, before the 07:17 refresh');
  }
  assert.equal(scheduleNotice('2026-12-14', '2026-12-18'), 'These are saved listings for 14 Dec, not today’s.');
  assert.equal(utils.listingsName('2026-12-17', '2026-12-18'), 'Yesterday’s listings');
  assert.equal(utils.listingsName('2026-12-17', '2026-12-17'), 'Today’s listings');
  assert.equal(utils.listingsName('2026-12-14', '2026-12-18'), 'Listings for 14 Dec');
});

test('after midnight a movie page shows ONE warm notice, leading with today’s early listings', () => {
  const p = K.page(`?movie=${DUNE}`, {data:afterMidnight(), now:K.at('2026-12-18', '00:30')});
  const [only, ...more] = notices(p.view());
  assert.equal(more.length, 0, 'one notice, not two');
  assert.ok(K.hasClass(only, 'is-stale'), 'the warm tone marks listings that are not today’s');
  assert.match(K.squash(only), /^These are yesterday’s listings \(17 Dec\)\. Today’s usually arrive around 07:17 WITA\./);
  assert.equal(K.squash(K.byKey(only, 'see-next')), 'See today’s early listings (4 movies)');
  p.press('see-next');
  assert.deepEqual(p.effects.at(-1), ['day', 'tomorrow'], 'the button opens the early listings');
  const filtered = K.page(`?movie=${DUNE}&experience=premiere`, {data:afterMidnight(), now:K.at('2026-12-18', '00:30')});
  assert.equal(K.rows(filtered.view()).length, 0);
  assert.ok(notices(filtered.view()).some(item => /yesterday’s listings/.test(K.squash(item))), 'even with no rows, yesterday’s listings are flagged');
});

test('today’s notice keeps its neutral tone; sessions still to come need no notice; early listings say they are early', () => {
  const late = K.page(`?movie=${DUNE}`, {now:K.at('2026-12-18', '23:50')});
  const [tonight] = notices(late.view());
  assert.ok(!K.hasClass(tonight, 'is-stale'));
  assert.match(K.squash(tonight), /^All of today’s sessions for this movie have started\./);
  assert.equal(notices(K.page(`?movie=${DUNE}`, {now:K.at('2026-12-18', '11:00')}).view()).length, 0, 'sessions still to come: no notice');
  const early = K.page(`?movie=${DUNE}&day=tomorrow`, {now:K.at('2026-12-18', '11:00')});
  assert.match(K.squash(notices(early.view())[0]), /^Early listings: only movies already on presale\./);
});

test('the language line links to each source that can report it, and to no other site', () => {
  const sources = [['CGV', 'https://www.cgv.id/en/movies/info/26082500'], ['Wikidata', 'https://www.wikidata.org/wiki/Q113244839'],
    ['Wikipedia', 'https://en.wikipedia.org/wiki/Avengers:_Doomsday'], ['Wikipedia', 'https://id.wikipedia.org/wiki/Avengers:_Doomsday'],
    ['LSF', 'https://lsf.go.id/en/film/dune-part-three/1755']];
  const spoken = data => K.byClass(K.page(`?movie=${DUNE}`, {data}).view(), 'spoken')[0];
  for (const [sourceName, sourceUrl] of sources) {
    const line = spoken(withLanguage({status:'verified', codes:['en'], sourceName, sourceUrl}));
    const link = K.find(line, node => node.tag === 'a');
    assert.equal(K.squash(line), 'Spoken in English ↗');
    assert.equal(link.props.href, sourceUrl, `${sourceName} is linked`);
    assert.equal(link.props.title, `Language reported by ${sourceName}`);
    assert.equal(link.props.target, '_blank');
  }
  const forged = spoken(withLanguage({status:'verified', codes:['en'], sourceName:'CGV', sourceUrl:'https://cgv.id.evil.example/x'}));
  assert.equal(K.squash(forged), 'Spoken in English');
  assert.equal(K.find(forged, node => node.tag === 'a'), null, 'an unknown host is not linked');
});

test('a movie with no reported language says "Language not listed", on its page, its card and in the filter', () => {
  const data = withLanguage({status:'unavailable'});
  const page = K.page(`?movie=${DUNE}`, {data});
  assert.equal(K.squash(K.byClass(page.view(), 'unlisted')[0]), 'Language not listed');
  const home = K.page('', {data});
  const card = K.byKey(home.view(), `movie:${DUNE}`);
  assert.match(K.squash(card), /Language not listed$/);
  const options = K.findAll(K.byKey(home.view(), 'language'), node => node.tag === 'option');
  assert.ok(options.some(option => option.props.value === 'unknown' && K.squash(option) === 'Language not listed'), 'the filter uses the same words');
  const filtered = K.page(`?movie=${DUNE}&language=id`, {data});
  assert.equal(K.squash(K.byClass(filtered.view(), 'unlisted')[0]), 'Language not listed · may not be in Indonesian');
  const known = K.page(`?movie=${DUNE}`);
  assert.equal(K.squash(K.byClass(known.view(), 'spoken')[0]), 'Spoken in English ↗');
  const code = ['island-views.js', 'island-state.js', 'app.js'].map(K.read).join('\n');
  assert.doesNotMatch(code, /'Unknown'|Language unknown|Spoken language: /, 'no "Unknown" left');
});

test('the "Language not listed" filter explains which language a hidden movie has, with a one-tap reset', () => {
  const p = K.page('?movie=2026/pok-ame-ame&language=unknown');
  assert.equal(K.rows(p.view()).length, 0);
  assert.match(K.squash(p.view()), /POK AME AME has a listed language: Indonesian\./);
  assert.equal(K.squash(K.byKey(p.view(), 'reset-language')), 'Show any language');
  p.press('reset-language');
  assert.equal(p.state.language, '');
  assert.ok(K.rows(p.view()).length > 0, 'the cinemas are back');
});

// Visible strings: literals with a space or a capital letter (class names and ids have neither).
function visibleStrings(source) {
  const literals = [...source.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map(match => (match[1] ?? match[2]).replace(/\$\{[^}]*\}/g, ' '));
  return literals.filter(text => / |^[A-Z]/.test(text));
}
test('every visible string says "movie" and "cinema", never "film", "venue" or "studio"', () => {
  const source = ['island-views.js', 'island-state.js', 'island-map.js'].map(K.read).join('\n').replace(/^\s*\/\/.*$/gm, '');
  const strings = visibleStrings(source).filter(text => !/^[\w-]+:/.test(text) && !/^https:/.test(text));
  assert.ok(strings.length > 60, `found ${strings.length} visible strings`);
  for (const text of strings) assert.doesNotMatch(text, /\b(?:films?|venues?|studio)\b/i, text);
  for (const query of [`?movie=${DUNE}`, '', '?cinema=beachwalk-xxi', `?movie=${DUNE}&sort=distance`]) {
    assert.doesNotMatch(K.squash(K.page(query).view()), /\b(?:films?|venues?|studio)\b/i, query);
  }
  const html = K.read('index.html');
  const sheet = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  assert.doesNotMatch(sheet.replace(/<(?:[^>"]|"[^"]*")*>/g, ' '), /\b(?:films?|venues?|studio)\b/i);
  assert.match(K.squash(K.page(`?movie=${DUNE}`).view()), /Seats & screen/, 'the seats control keeps its name');
});

test('movie-page controls are touch-sized, and the language and source share one sentence', () => {
  for (const selector of ['.seg button', '.select', '.day-switch button', '.chip', '.t.fold']) assert.ok(tapHeight(selector) >= 44, `${selector}: ${tapHeight(selector)} px`);
  // An inline link at 13.5px text is 18px tall; vertical padding grows its tap box past 24px without moving the line.
  const padding = Number(rule('.lang-line a').match(/padding-block: (\d+)px;/)[1]);
  assert.ok(18 + 2 * padding >= 24, 'the language and JadwalNonton links are at least 24px inline targets');
  const line = K.byClass(K.page(`?movie=${DUNE}`).view(), 'lang-line')[0];
  assert.equal(K.squash(line), 'Spoken in English ↗ · JadwalNonton listing ↗', 'one sentence: the language, then the source listing');
  assert.equal(K.findAll(line, node => node.tag === 'a').length, 2);
});

test('the price range never breaks at its dash, and an empty result hides the order line', () => {
  const p = K.page(`?movie=${DUNE}`);
  const range = K.squash(K.byClass(p.view(), 'range')[0]);
  assert.match(range, /^Rp[\d.]+–\u2060Rp[\d.]+$/, 'a word joiner follows the dash');
  const empty = K.page(`?movie=${DUNE}&experience=premiere&at=23:45`);
  assert.equal(K.rows(empty.view()).length, 0);
  assert.equal(K.byClass(empty.view(), 'order').length, 0, 'no "0 cinemas · soonest first" line over nothing');
  assert.match(K.squash(K.byClass(empty.view(), 'notice')[0]), /^No listings for Dune: Part Three in XXI Premiere\./);
});
