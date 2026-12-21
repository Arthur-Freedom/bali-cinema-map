'use strict';
// Guards "Tomorrow (early listings)" (18 Dec 2026; island redesign the same day). The next day's presale listings
// are offered only when today's snapshot announces them, downloaded only when someone asks, shown with a caption
// and without past or next marks, kept in the link as ?day=tomorrow, and never reach the alerts.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');
const utils = K.U;
const app = K.read('app.js'), html = K.read('index.html');
const helper = name => {
  assert.equal(typeof utils[name], 'function', `showtime-utils.js should export ${name}`);
  return utils[name];
};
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

// 17 Dec: two films today; 18 Dec: only the presale film is listed early.
const today = {
  date: '2026-12-17', refreshedAt: '2026-12-17T13:20:00+08:00', sources: [{cinemaId: 'beachwalk-xxi'}],
  movies: [{id: 'test/today-only', title: 'CLAUDE-TEST Today Only'}, {id: 'test/presale', title: 'CLAUDE-TEST Presale'}],
  screenings: [{movieId: 'test/today-only', cinemaId: 'beachwalk-xxi', format: 'Regular 2D', price: 40000, times: ['19:00']},
    {movieId: 'test/presale', cinemaId: 'beachwalk-xxi', format: 'Regular 2D', price: 40000, times: ['21:00']}],
  next: {date: '2026-12-18', movieIds: ['test/presale'], screeningCount: 1},
};
const tomorrow = {
  date: '2026-12-18', refreshedAt: '2026-12-17T13:21:00+08:00',
  movies: [{id: 'test/presale', title: 'CLAUDE-TEST Presale'}],
  screenings: [{movieId: 'test/presale', cinemaId: 'beachwalk-xxi', format: 'Regular 2D', price: 40000, times: ['09:00', '21:00']}],
};


for (const movie of [...today.movies, ...tomorrow.movies]) movie.url = `https://jadwalnonton.com/film/${movie.id.replace('test/', 'claude-test-')}/`;
const cinemas = K.json('cinemas.json').cinemas;
const page = (query, time) => K.page(query, {now:K.at('2026-12-17', time), data:K.realData({today, nextDay:tomorrow, cinemas})});
const titles = view => K.byClass(view, 'card-title').map(K.squash);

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

test('the switch sits in the top bar, hidden until offered, and the early caption is the agreed sentence', () => {
  const bar = html.slice(html.indexOf('<header class="topbar"'), html.indexOf('</header>', html.indexOf('<header class="topbar"')));
  assert.match(bar, /<div id="day-switch" class="day-switch" role="group" aria-label="Listings day" hidden>/, 'the switch starts hidden');
  assert.match(bar, /<button id="day-today" type="button" aria-pressed="true">Today<\/button>/);
  assert.match(bar, /<button id="day-tomorrow" type="button" aria-pressed="false">Tomorrow<\/button>/);
  assert.match(functionSource('renderDaySwitch'), /\$\('day-switch'\)\.hidden = !offer;/, 'shown only when offered');
  const tomorrow = page('?day=tomorrow', '20:00');
  assert.match(K.squash(tomorrow.view()), /Early listings/);
  assert.match(K.squash(tomorrow.footer()), /Only movies already on presale are listed\. More are usually added on the day\./);
  const everything = ['app.js', 'island-views.js', 'island-state.js', 'island-map.js', 'index.html'].map(K.read).join('\n');
  assert.doesNotMatch(everything, /\bBook\b|Buy ticket/i, 'booking stays out of scope');
});

test('showtimes-next.json is downloaded only when someone asks for it, once, and checked before use', async () => {
  const head = html.slice(0, html.indexOf('</head>'));
  assert.doesNotMatch(head, /showtimes-next/, 'the page does not start this download early');
  assert.equal([...app.matchAll(/fetch\('\.\/showtimes-next\.json'/g)].length, 1, 'one place downloads the early listings');
  assert.ok(functionSource('loadNextListing').includes("fetch('./showtimes-next.json'"), 'that place is loadNextListing');
  assert.equal([...app.matchAll(/loadNextListing\(/g)].length, 2, 'loadNextListing is defined once and called once');
  assert.match(app.slice(app.indexOf('async function showDay('), app.indexOf('async function retry(')), /if \(offer && day === next\) \{\s*try \{ await loadNextListing\(offer\); \}/, 'only for the next day, and only when offered');
  const calls = [];
  const run = json => {
    const fetch = (url, options) => { calls.push([url, options]); return Promise.resolve({ok:true, json:() => Promise.resolve(json)}); };
    const data = {nextDay:null};
    return {data, ...new Function('fetch', 'U', 'data', `let nextRequest = null;\n${functionSource('loadNextListing')}\nreturn {loadNextListing};`)(fetch, utils, data)};
  };
  const offer = {date:'2026-12-18', movieIds:['test/presale']};
  const fresh = run(tomorrow);
  assert.equal(await fresh.loadNextListing(offer), tomorrow);
  await fresh.loadNextListing(offer);
  assert.deepEqual(calls, [['./showtimes-next.json', {cache:'no-store'}]], 'downloaded once, uncached like showtimes.json');
  const stale = run({...tomorrow, date:'2026-12-17'});
  await assert.rejects(stale.loadNextListing(offer), /not for the announced day/);
  assert.equal(stale.data.nextDay, null, 'a stale file is never shown');
});

test('on Tomorrow the island lists the early movies, and the link keeps day=tomorrow', () => {
  const early = page('?day=tomorrow', '20:00');
  const view = early.view();
  assert.deepEqual(titles(view), ['CLAUDE-TEST Presale'], 'only the movies listed early');
  assert.equal(K.squash(K.byId(view, 'view-title')), 'On presale for Fri 18 Dec');
  early.press('seat:regular');
  assert.equal(new URL(early.location.href).searchParams.get('day'), 'tomorrow');
  const normal = page('?experience=regular', '20:00');
  assert.deepEqual(titles(normal.view()).sort(), ['CLAUDE-TEST Presale', 'CLAUDE-TEST Today Only']);
  normal.press('seat:regular');
  assert.equal(new URL(normal.location.href).searchParams.get('day'), null, 'today is the default and needs no parameter');
});

test('early listings highlight the first time without marking any past', () => {
  const early = page('?day=tomorrow&movie=test/presale', '23:30').view();
  const chips = K.byClass(early, 't');
  assert.deepEqual(chips.map(K.squash), ['First: 09:00', '21:00']);
  assert.ok(chips.every(chip => !K.hasClass(chip, 'past')));
  const tonight = page('?movie=test/today-only', '19:30').view();
  assert.ok(K.byClass(tonight, 'fold').length === 1, 'today folds the started session under "1 earlier"');
  const night = page('?movie=test/presale', '20:00').view();
  assert.deepEqual(K.byClass(night, 't').filter(chip => K.hasClass(chip, 'next')).map(K.squash), ['Next: 21:00'], 'and lights the next one');
});

test('when today is over, the notice offers the early listings with the number of movies', () => {
  const p = page('', '23:30');
  const view = p.view();
  const button = K.byKey(view, 'see-next');
  assert.match(K.squash(button), /Tomorrow · 1 movie\b/);
  assert.equal(button.props['aria-label'], 'See tomorrow’s early listings (1 movie)');
  p.press('see-next');
  assert.deepEqual(p.effects.at(-1), ['day', 'tomorrow']);
  assert.equal(K.byKey(p.view(), 'see-next'), null, 'no such button on the early listings themselves');
  const quiet = K.page('', {now:K.at('2026-12-17', '23:30'), data:K.realData({today:{...today, next:undefined}, nextDay:null, cinemas})});
  assert.equal(K.byKey(quiet.view(), 'see-next'), null, 'no button without an announcement');
});

test('the alerts and a movie opened from the new-movies notice stay on today\'s snapshot', () => {
  assert.match(app, /window\.CinemaMovieAlerts\?\.update\(json\)/, 'alerts get today\'s snapshot');
  const choose = app.slice(app.indexOf("window.addEventListener('cinema:choose-movie'"), app.indexOf('// Keep "next" times'));
  assert.match(choose, /day:'today'/, 'a movie picked in the notice opens on today');
  assert.match(choose, /data\.today\?\.movies\.some/, 'and only if today lists it');
});

test('Bali midnight makes early listings Today at the root, with Yesterday explicitly linked', () => {
  const data = K.realData({today, nextDay:tomorrow, cinemas});
  const now = K.at('2026-12-18','19:04');
  const current = K.page('', {data, now});
  assert.equal(K.V.model(current.ctx()).listing.date, '2026-12-18');
  const old = K.page('?day=yesterday', {data, now});
  assert.equal(K.V.model(old.ctx()).listing.date, '2026-12-17');
  assert.doesNotMatch(K.squash(old.view()), /Nothing left today|Done today/);
  assert.equal(new URL(K.S.writeHref(old.location.href,old.ctx().state)).searchParams.get('day'), 'yesterday');
  old.press('see-next');
  assert.equal(new URL(old.location.href).searchParams.get('day'), null);
  assert.equal(K.V.model(old.ctx()).listing.date, '2026-12-18');
});
