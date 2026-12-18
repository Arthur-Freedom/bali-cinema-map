'use strict';
// Guards the movie controls (UX review, 17 Dec 2026; island redesign, 18 Dec 2026): a seats or language filter
// never drops the movie someone opened, the sort lives with the rows it orders, and Nearest says why it needs a
// starting point instead of sitting greyed out. Runs the real views and store on CLAUDE-TEST listings.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');

const app = K.read('app.js');
const cinemas = K.json('cinemas.json').cinemas;
const movies = [
  {id:'test/film-without-imax', title:'CLAUDE-TEST Film Without IMAX', languageInfo:{status:'verified', codes:['id']}, url:'https://jadwalnonton.com/film/claude-test-a/'},
  {id:'test/imax-film', title:'CLAUDE-TEST IMAX Film', languageInfo:{status:'verified', codes:['en']}, url:'https://jadwalnonton.com/film/claude-test-b/'},
];
const listing = {date:'2026-12-18', refreshedAt:'2026-12-18T07:30:00+08:00', sources:[], movies, screenings:[
  {movieId:'test/film-without-imax', cinemaId:cinemas[0].id, format:'Regular 2D', price:30000, times:['20:00']},
  {movieId:'test/imax-film', cinemaId:cinemas[1].id, format:'IMAX 2D', price:70000, times:['21:00']},
]};
const page = query => K.page(query, {data:K.realData({today:listing, nextDay:null, cinemas})});
const title = view => K.squash(K.byId(view, 'view-title'));
const params = p => new URL(p.location.href).searchParams;

test('a seats choice that excludes the opened movie keeps the movie and its ?movie= link', () => {
  // The chip itself is greyed out when the movie has no such room, so this arrives by a shared link.
  assert.equal(K.byKey(page('?movie=test/film-without-imax').view(), 'seat:imax').props.disabled, true);
  const p = page('?movie=test/film-without-imax&experience=imax');
  p.press('sort:price'); // any change rewrites the address
  const view = p.view();
  assert.equal(title(view), 'CLAUDE-TEST Film Without IMAX', 'the movie stays open');
  assert.equal(params(p).get('movie'), 'test/film-without-imax', 'the shared link keeps the movie');
  assert.equal(params(p).get('experience'), 'imax');
  assert.match(K.squash(view), /No listings for CLAUDE-TEST Film Without IMAX in big-screen rooms\./, 'the view says which filter hides it');
});

test('going back to Any seats shows the same movie\'s cinemas again', () => {
  const p = page('?movie=test/film-without-imax&experience=imax');
  p.press('seat:');
  assert.equal(title(p.view()), 'CLAUDE-TEST Film Without IMAX');
  assert.equal(K.rows(p.view()).length, 1);
  assert.equal(params(p).get('experience'), null);
});

test('a spoken language that excludes the opened movie keeps the movie too', () => {
  const p = page('?movie=test/film-without-imax');
  p.choose('language', 'en');
  const view = p.view();
  assert.equal(title(view), 'CLAUDE-TEST Film Without IMAX');
  assert.equal(params(p).get('language'), 'en');
  assert.match(K.squash(view), /CLAUDE-TEST Film Without IMAX is not listed in English\./);
});

test('without an opened movie, a filter lists only the movies that match', () => {
  const view = page('?experience=imax').view();
  assert.deepEqual(K.byClass(view, 'card-title').map(K.squash), ['CLAUDE-TEST IMAX Film']);
  assert.match(K.squash(K.find(view, node => K.hasClass(node, 'sub'))), /^1 movie at 1 of 12 cinemas · big-screen rooms\./, 'and says what narrowed it');
});

test('the view says which filter hides the movie and offers a one-tap reset in that filter\'s words', () => {
  const seats = page('?movie=test/film-without-imax&experience=imax');
  assert.equal(K.squash(K.byKey(seats.view(), 'reset-seats')), 'Show any seats or screen');
  seats.press('reset-seats');
  assert.equal(seats.state.experience, '');
  const language = page('?movie=test/film-without-imax&language=en');
  assert.equal(K.squash(K.byKey(language.view(), 'reset-language')), 'Show any language');
  language.press('reset-language');
  assert.equal(language.state.language, '');
});

test('the sort sits right above the rows it orders, and only where there is something to order', () => {
  const view = K.page('?movie=2026/dune-messiah').view();
  const order = view.children.map(node => (typeof node === 'object' ? node.props.class || node.tag : 'text'));
  const controls = order.indexOf('controls'), list = view.children.findIndex(node => node.props?.id === 'comparison-rows');
  assert.ok(controls >= 0 && list > controls, 'controls come before the rows');
  assert.ok(K.find(view.children[controls], node => node.props?.role === 'group' && node.props['aria-label'] === 'Sort cinemas'), 'the sort is in them');
  assert.equal(K.find(K.page('').view(), node => node.props?.['aria-label'] === 'Sort cinemas'), null, 'the island lists cinemas by area: no sort there');
});

test('Nearest stays pressable and says it needs a starting point', () => {
  const p = K.page('?movie=2026/dune-messiah');
  const nearest = K.byKey(p.view(), 'sort:distance');
  assert.ok(!nearest.props.disabled, 'never greyed out');
  p.press('sort:distance');
  assert.ok(K.find(p.view(), node => K.hasClass(node, 'where')), 'it asks "Nearest from where?"');
});

test('a reset button that disappears hands keyboard focus to the title instead of dropping it', () => {
  const render = app.slice(app.indexOf('function render()'), app.indexOf('function renderClock('));
  assert.match(render, /const focused = document\.activeElement\?\.closest\?\.\('#view \[data-key\]'\)\?\.getAttribute\('data-key'\);/, 'the focused control is remembered by its key');
  assert.match(render, /if \(focused && \(!document\.activeElement \|\| document\.activeElement === document\.body\)\) focusKey\(focused\);/);
  const focusKey = app.slice(app.indexOf('function focusKey('), app.indexOf('function focusTitle('));
  assert.match(focusKey, /if \(element\) element\.focus\(\{preventScroll:true\}\); else focusTitle\(\);/, 'a control that is gone gives focus to the title');
  // The reset is keyed, so while it exists focus returns to it after each redraw.
  assert.ok(K.byKey(page('?movie=test/film-without-imax&experience=imax').view(), 'reset-seats'));
});
