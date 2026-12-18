'use strict';
// Guards "Tomorrow (early listings)" in Compare (18 Dec 2026). The next day's presale listings are
// offered only when today's snapshot announces them, downloaded only when someone asks, shown with
// a caption and without past or next marks, kept in the link as ?day=tomorrow, and never reach the
// map popup or the alerts. Runs real functions from app.js against small stand-ins, like
// test_ux_controls.cjs. PAGE_ROOT=<dir> runs the same checks against another copy of the site.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.PAGE_ROOT || path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('app.js'), html = read('index.html');
const utils = require(path.join(root, 'showtime-utils.js'));

// The source of one function declaration in app.js, braces balanced.
function functionSource(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `app.js should define ${name}`);
  let depth = 0;
  for (let i = app.indexOf('{', start); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`unbalanced braces in ${name}`);
}
const helper = name => {
  assert.equal(typeof utils[name], 'function', `showtime-utils.js should export ${name}`);
  return utils[name];
};

class FakeOption { constructor(text, value) { this.textContent = text; this.value = value; } }
function fakeSelect() {
  let options = [], value = '';
  return {
    disabled: false,
    get options() { return options; },
    replaceChildren(...children) { options = children; value = children[0]?.value ?? ''; },
    add(option) { options.push(option); },
    get value() { return value; },
    set value(next) { value = options.some(option => option.value === next) ? next : ''; },
  };
}

// 17 Dec: two films today; 18 Dec: only the presale film is listed early.
const today = {
  date: '2026-12-17', refreshedAt: '2026-12-17T13:20:00+08:00', sources: [{cinemaId: 'claude-test-kuta'}],
  movies: [{id: 'test/today-only', title: 'CLAUDE-TEST Today Only'}, {id: 'test/presale', title: 'CLAUDE-TEST Presale'}],
  screenings: [{movieId: 'test/today-only', cinemaId: 'claude-test-kuta', format: 'Regular 2D', price: 40000, times: ['19:00']},
    {movieId: 'test/presale', cinemaId: 'claude-test-kuta', format: 'Regular 2D', price: 40000, times: ['21:00']}],
  next: {date: '2026-12-18', movieIds: ['test/presale'], screeningCount: 1},
};
const tomorrow = {
  date: '2026-12-18', refreshedAt: '2026-12-17T13:21:00+08:00',
  movies: [{id: 'test/presale', title: 'CLAUDE-TEST Presale'}],
  screenings: [{movieId: 'test/presale', cinemaId: 'claude-test-kuta', format: 'Regular 2D', price: 40000, times: ['09:00', '21:00']}],
};

test('the switch is offered only when today\'s snapshot announces films for the next day', () => {
  const nextDayInfo = helper('nextDayInfo');
  assert.deepEqual(nextDayInfo(today, '2026-12-17'), {date: '2026-12-18', movieIds: ['test/presale'], label: 'Tomorrow'});
  assert.equal(nextDayInfo({...today, next: {...today.next, movieIds: []}}, '2026-12-17'), null, 'no early films: no switch');
  assert.equal(nextDayInfo({...today, next: undefined}, '2026-12-17'), null, 'a snapshot without the announcement: no switch');
  assert.equal(nextDayInfo({...today, next: {...today.next, date: '2026-12-19'}}, '2026-12-17'), null, 'only the day after the snapshot');
  assert.equal(nextDayInfo(today, '2026-12-18').label, 'Today', 'after midnight, before the 07:17 refresh, the early listings are today\'s');
  assert.equal(nextDayInfo(today, '2026-12-19'), null, 'early listings for a day that has passed are never offered');
  assert.equal(helper('dayLabel')('2026-12-17', '2026-12-18'), 'Yesterday');
});

test('a downloaded showtimes-next.json is used only if it is the announced day and lists screenings', () => {
  const isNextListing = helper('isNextListing');
  const offer = {date: '2026-12-18', movieIds: ['test/presale']};
  assert.equal(isNextListing(tomorrow, offer), true);
  assert.equal(isNextListing({...tomorrow, date: '2026-12-17'}, offer), false, 'a stale file from the previous refresh');
  assert.equal(isNextListing({...tomorrow, screenings: []}, offer), false);
  assert.equal(isNextListing(null, offer), false);
});

test('the switch sits beside the date line, hidden until offered, and the caption is the agreed sentence', () => {
  const row = html.slice(html.indexOf('<div class="listing-day">'), html.indexOf('</div>', html.indexOf('id="day-switch"')) + 6);
  assert.ok(row.length > 30, 'index.html has the date line row');
  assert.match(row, /id="movie-data-status"/, 'the date line is in the row');
  assert.match(row, /<div id="day-switch"[^>]*role="group"[^>]*hidden>/, 'the switch starts hidden');
  assert.match(row, /<button id="day-today" type="button" aria-pressed="true"[^>]*>Today<\/button>/);
  assert.match(row, /<button id="day-tomorrow" type="button" aria-pressed="false"[^>]*>Tomorrow<\/button>/);
  assert.match(html, /<p id="early-note" class="early-note" hidden>Early listings: only movies already on presale\. More are usually added on the day\.<\/p>/);
  assert.doesNotMatch(app + html, /\bBook\b|Buy ticket/i, 'booking stays out of scope');
});

test('showtimes-next.json is downloaded only when someone asks for it, once, and checked before use', async () => {
  const head = html.slice(0, html.indexOf('</head>'));
  assert.doesNotMatch(head, /showtimes-next/, 'the page does not start this download early');
  const fetches = [...app.matchAll(/fetch\('\.\/showtimes-next\.json'/g)];
  assert.equal(fetches.length, 1, 'one place downloads the early listings');
  assert.ok(functionSource('loadNextListing').includes("fetch('./showtimes-next.json'"), 'that place is loadNextListing');
  assert.equal([...app.matchAll(/loadNextListing\(/g)].length, 2, 'loadNextListing is defined once and called once');
  assert.ok(functionSource('resolveDay').includes('loadNextListing(offer)'), 'only resolveDay calls it, and only for the next day');
  assert.match(functionSource('resolveDay'), /if \(day !== 'tomorrow' \|\| !offer\) return/, 'today never downloads it');

  const calls = [];
  const run = data => {
    const fetch = (url, options) => { calls.push([url, options]); return Promise.resolve({ok: true, json: () => Promise.resolve(data)}); };
    return new Function('fetch', 'isNextListing',
      `let nextListing = null, nextRequest = null;\n${functionSource('loadNextListing')}\nreturn {loadNextListing, current: () => nextListing};`)(fetch, utils.isNextListing);
  };
  const offer = {date: '2026-12-18', movieIds: ['test/presale']};
  const fresh = run(tomorrow);
  assert.equal(await fresh.loadNextListing(offer), tomorrow);
  await fresh.loadNextListing(offer);
  assert.deepEqual(calls, [['./showtimes-next.json', {cache: 'no-store'}]], 'downloaded once, uncached like showtimes.json');
  const stale = run({...tomorrow, date: '2026-12-17'});
  await assert.rejects(stale.loadNextListing(offer), /not for the announced day/);
  assert.equal(stale.current(), null, 'a stale file is never shown');
});

function controls(listing, compareDay) {
  const movieSelect = fakeSelect(), movieLanguage = {value: ''}, priceSort = {value: 'price'}, movieDataStatus = {textContent: ''};
  const window = {location: {href: 'https://example.test/bali-cinema-map/?movie=test/presale'}, history: {replaceState(_, __, url) { window.location.href = String(url); }}};
  const scope = {listing, showtimes: today, compareDay, comparing: true, movieSelect, movieLanguage, priceSort, movieDataStatus,
    matchesMovieType: utils.matchesMovieType, matchesMovieLanguage: utils.matchesMovieLanguage,
    languageFilterKeeps: utils.languageFilterKeeps, NO_LANGUAGE: 'Language not listed', Option: FakeOption, window, movieExperience: () => ''};
  const fns = new Function(...Object.keys(scope),
    `${functionSource('updateMovieChoices')}\n${functionSource('updateMovieUrl')}\nreturn {updateMovieChoices, updateMovieUrl};`)(...Object.values(scope));
  return {...fns, movieSelect, movieDataStatus, search: () => new URL(window.location.href).searchParams};
}

test('in tomorrow mode the controls list the early films, and the link keeps day=tomorrow', () => {
  const early = controls(tomorrow, 'tomorrow');
  early.updateMovieChoices('test/presale'); early.updateMovieUrl();
  assert.deepEqual(early.movieSelect.options.slice(1).map(option => option.value), ['test/presale'], 'only the films listed early');
  assert.equal(early.movieSelect.value, 'test/presale');
  assert.equal(early.movieDataStatus.textContent, '1 movie on presale for 18 Dec');
  assert.equal(early.search().get('day'), 'tomorrow');
  assert.equal(early.search().get('movie'), 'test/presale');
  const normal = controls(today, 'today');
  normal.updateMovieChoices(); normal.updateMovieUrl();
  assert.equal(normal.search().get('day'), null, 'today is the default and needs no parameter');
  assert.equal(normal.movieDataStatus.textContent, '2 movies · listings for 17 Dec');
});

test('early listings show plain times: nothing is marked past or next', () => {
  const mark = (compareDay, listing, time, next, now) => {
    const span = {textContent: '', className: '', title: ''};
    new Function('compareDay', 'listing', `${functionSource('markSession')}\nreturn markSession;`)(compareDay, listing)(span, time, next, now);
    return span;
  };
  const night = Date.parse('2026-12-17T23:30:00+08:00');
  const early = mark('tomorrow', tomorrow, '09:00', {time: '09:00'}, night);
  assert.deepEqual([early.textContent, early.className], ['09:00', ''], 'tomorrow\'s first session is a plain time');
  const started = mark('today', today, '19:00', null, night);
  assert.deepEqual([started.className, started.title], ['past-showtime', 'Already started'], 'today still marks started sessions');
  const next = mark('today', today, '21:00', {time: '21:00'}, Date.parse('2026-12-17T20:00:00+08:00'));
  assert.equal(next.textContent, 'Next · 21:00');
});

test('the night notice offers the early listings with the number of movies', () => {
  const text = new Function(`const movieCount = count => \`\${count} \${count === 1 ? 'movie' : 'movies'}\`;\n${functionSource('nextDayButtonText')}\nreturn nextDayButtonText;`)();
  assert.equal(text({label: 'Tomorrow', movieIds: ['a', 'b']}), 'See tomorrow’s early listings (2 movies)');
  assert.equal(text({label: 'Tomorrow', movieIds: ['a']}), 'See tomorrow’s early listings (1 movie)');
  assert.equal(text(null), '', 'no button without an announcement');
  assert.match(functionSource('showNightNotice'), /compareDay === 'today' \? nextOffer\(\)/, 'offered from today\'s notice only');
});

test('the map popup, alerts and the popup\'s film links stay on today\'s snapshot', () => {
  assert.match(functionSource('cinemaFilmList'), /cinemaFilms\(showtimes, c\.id\)/, 'the popup reads today\'s schedule');
  assert.match(app, /window\.CinemaMovieAlerts\?\.update\(data\)/, 'alerts get today\'s snapshot');
  const choose = app.slice(app.indexOf("addEventListener('cinema:choose-movie'"), app.indexOf('function switchView('));
  assert.match(choose, /showDay\('today'/, 'a film picked in the popup opens Compare on today');
});
