'use strict';
// Flows a person actually runs, on the island (concept 3, 18 Dec 2026):
// 1. The owner's question, "the cheapest Big seats for movie X", takes no more taps than before.
// 2. Tapping the map for a starting point keeps the same movie, now nearest first; cancelling changes nothing.
// 3. A language filter keeps movies whose language no source lists yet, marked as not listed, instead of hiding them
//    (Avengers: Doomsday vanished under English once).
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');
const utils = K.U;

const app = K.read('app.js'), map = K.read('island-map.js'), readme = K.read('README.md');
const AVENGERS = '2026/avengers-doomsday', DUNE = '2026/dune-messiah';
const rowPrices = row => K.byClass(row, 'price').map(node => Number(K.squash(node).replace(/\D/g, '')));

// 1. Before the redesign (origin/main, 18 Dec 2026): "Compare movies", pick the movie in the select, then the
// Big seats chip; the table was cheapest first by default. Three taps.
const OLD_TAPS = 3;
test('the owner\'s "cheapest Big seats for movie X" takes no more taps than before, and fewer once Cheapest is remembered', () => {
  const p = K.page('');
  let taps = 0;
  const tap = key => { p.press(key); taps++; };
  tap(`movie:${AVENGERS}`); // the movie's card on the island
  tap('seat:big-seats');
  tap('sort:price');
  assert.ok(taps <= OLD_TAPS, `${taps} taps, no more than ${OLD_TAPS}`);
  const view = p.view();
  const offers = K.page('').data.today.screenings.filter(s => s.movieId === AVENGERS && utils.matchesMovieType(s.format, 'big-seats'));
  const cheapest = Math.min(...offers.map(s => s.price));
  const first = K.rows(view)[0];
  assert.equal(Math.min(...rowPrices(first)), cheapest, 'the first row is the cheapest big-seat room for the movie');
  assert.match(K.squash(first), /Premiere|VIP|Executive/);
  assert.ok(K.pressed(K.byKey(view, 'seat:big-seats')));
  assert.match(K.squash(first), /Lowest listed/, 'and says so');
  assert.match(p.location.href, /movie=2026\/avengers-doomsday&experience=big-seats&sort=price/, 'the answer is a link');
  // Next visit: Cheapest is remembered, so it is two taps.
  const next = K.page('', {storage:p.storage});
  next.press(`movie:${AVENGERS}`);
  next.press('seat:big-seats');
  assert.equal(Math.min(...rowPrices(K.rows(next.view())[0])), cheapest, 'two taps on the next visit');
});

// 2. A starting point from the map.
test('Tap the map from the Nearest card asks the map to pick, and the point keeps the same movie, nearest first', () => {
  const p = K.page(`?movie=${DUNE}&sort=distance`);
  p.press('pick');
  assert.deepEqual(p.effects.at(-1), ['pick'], 'the map takes over (full screen on phones)');
  assert.equal(p.history.length, 1, 'nothing navigates away from the movie');
  p.act.point(115.1682, -8.6913, 'your point on the map'); // what CinemaMap.onPick calls
  assert.equal(p.state.movie, DUNE, 'the same movie');
  assert.equal(p.state.sort, 'distance');
  const km = K.rows(p.view()).map(row => Number(K.squash(K.find(row, node => K.hasClass(node, 'meta'))).match(/([\d.]+) km/)[1]));
  assert.deepEqual(km, [...km].sort((a, b) => a - b), 'nearest first');
  assert.match(app, /onPick:\(lng, lat\) => act\.point\(lng, lat, 'your point on the map'\)/);
});

test('once a point is set, keyboard focus lands on "Change" beside it, not on the page', () => {
  const p = K.page(`?movie=${DUNE}&sort=distance`);
  p.press('area:sanur');
  assert.deepEqual(p.effects.at(-1), ['originSet']);
  assert.ok(K.byKey(p.view(), 'change-origin'), 'Change is there to receive focus');
  assert.match(app, /originSet:\(\) => focusKey\('change-origin'\)/);
});

test('Cancel or Escape while picking returns to the same movie without setting a point; focus goes back to Tap the map', () => {
  assert.match(map, /if \(event\.key === 'Escape' && \(isOpen\(\) \|\| picking\)\) closeMap\(\);/, 'Escape closes the map');
  assert.match(map, /if \(wasPicking\) options\.onPickCancel\(\);/, 'and says the pick was cancelled');
  assert.match(app, /onPickCancel:\(\) => \{ store\.setUi\(\{picking:false\}\); focusKey\('pick'\); \}/);
  const p = K.page(`?movie=${DUNE}&sort=distance`);
  p.press('pick');
  assert.equal(p.state.origin, null, 'no point was set');
  assert.ok(K.find(p.view(), node => K.hasClass(node, 'where')), 'the card is still asking');
});

// 3. Languages.
const english = {id:'test/english', title:'CLAUDE-TEST English Movie', languageInfo:{status:'verified', codes:['en']}, url:'https://jadwalnonton.com/film/claude-test-english/'};
const unlisted = {id:'test/unlisted', title:'CLAUDE-TEST Language Not Listed', languageInfo:{status:'unavailable'}, url:'https://jadwalnonton.com/film/claude-test-unlisted/'};
const indonesian = {id:'test/indonesian', title:'CLAUDE-TEST Indonesian Movie', languageInfo:{status:'verified', codes:['id']}, url:'https://jadwalnonton.com/film/claude-test-indonesian/'};
const cinemas = K.json('cinemas.json').cinemas;
const listing = {date:'2026-12-18', refreshedAt:'2026-12-18T07:30:00+08:00', sources:[], movies:[unlisted, english, indonesian],
  screenings:[unlisted, english, indonesian].map(movie => ({movieId:movie.id, cinemaId:cinemas[0].id, format:'Regular 2D', price:30000, times:['20:00']}))};
const testPage = query => K.page(query, {data:K.realData({today:listing, nextDay:null, cinemas})});
const railTitles = view => K.byClass(view, 'card-title').map(K.squash);

test('a language filter keeps movies whose language is not listed yet, and only those it cannot rule out', () => {
  assert.equal(utils.languageFilterKeeps(unlisted, 'en'), true, 'not listed may well be English');
  assert.equal(utils.languageFilterKeeps(english, 'en'), true);
  assert.equal(utils.languageFilterKeeps(indonesian, 'en'), false, 'a listed other language rules it out');
  assert.equal(utils.languageFilterKeeps(unlisted, 'unknown'), true);
  assert.equal(utils.languageFilterKeeps(english, 'unknown'), false, '"Language not listed" still shows only those movies');
  assert.equal(utils.languageFilterKeeps(indonesian, ''), true);
  assert.equal(utils.matchesMovieLanguage(unlisted, 'en'), false, 'confirming a language never comes from a missing record');
});

test('under English the movie rail lists English movies first, then the ones whose language is not listed, marked so', () => {
  const view = testPage('?language=en').view();
  assert.deepEqual(railTitles(view), ['CLAUDE-TEST English Movie', 'CLAUDE-TEST Language Not Listed'], 'listed English first, never a listed other language');
  const card = K.find(view, node => node.props['data-key'] === 'movie:test/unlisted');
  assert.match(K.squash(card), /Language not listed$/);
});

test('without a language filter nothing is reordered; "Language not listed" lists only those movies', () => {
  assert.deepEqual(railTitles(testPage('').view()).sort(), ['CLAUDE-TEST English Movie', 'CLAUDE-TEST Indonesian Movie', 'CLAUDE-TEST Language Not Listed']);
  assert.deepEqual(railTitles(testPage('?language=unknown').view()), ['CLAUDE-TEST Language Not Listed']);
});

test('the opened movie\'s language line never claims the filtered language', () => {
  const line = query => K.squash(K.find(testPage(query).view(), node => K.hasClass(node, 'unlisted')));
  assert.equal(line('?movie=test/unlisted&language=en'), 'Language not listed · may not be in English');
  assert.equal(line('?movie=test/unlisted'), 'Language not listed');
  assert.equal(line('?movie=test/unlisted&language=unknown'), 'Language not listed');
});

test('the movie view uses the same rule as the rail, so an unlisted movie opened under English shows its cinemas', () => {
  assert.equal(K.rows(testPage('?movie=test/unlisted&language=en').view()).length, 1);
  assert.equal(K.rows(testPage('?movie=test/indonesian&language=en').view()).length, 0, 'a listed other language is ruled out');
});

test('the README describes the flows', () => {
  assert.match(readme, /Language not listed/);
  assert.match(readme, /keeps the same movie/);
  assert.match(readme, /cheapest Big seats/i);
});
