'use strict';
// A cinema lists the movies it shows today, from the saved schedule (showtimes.json). The map popup became the
// cinema's own page in the island redesign (18 Dec 2026): the same promises, on a real place page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {cinemaFilms} = require('../showtime-utils.js');

const schedule = {
  date: '2026-12-17',
  movies: [
    {id: '2026/dune', title: 'Dune: Part Three'},
    {id: '2026/pok', title: 'POK AME AME'},
    {id: '2026/avengers', title: 'Avengers: Doomsday'},
  ],
  screenings: [
    {movieId: '2026/dune', cinemaId: 'beachwalk', format: 'Premiere', price: 100000, times: ['21:00']},
    {movieId: '2026/dune', cinemaId: 'beachwalk', format: 'Reguler 2D', price: 40000, times: ['12:00', '18:15']},
    {movieId: '2026/pok', cinemaId: 'beachwalk', format: 'Reguler 2D', price: null, times: ['10:00', '13:00']},
    {movieId: '2026/avengers', cinemaId: 'beachwalk', format: 'Reguler 2D', price: 45000, times: ['16:30']},
    {movieId: '2026/avengers', cinemaId: 'galeria', format: 'Reguler 2D', price: 35000, times: ['17:00']},
    {movieId: '2026/not-listed', cinemaId: 'beachwalk', format: 'Reguler 2D', price: 30000, times: ['20:00']},
  ],
};
const at = time => Date.parse(`2026-12-17T${time}:00+08:00`);

// A movie heading as a screen reader hears it: the › after it is decoration (aria-hidden).
const heading = block => K.squash(K.find(block, node => node.tag === 'h3')).replace(/\s*›$/, '');

test('lists each film once per cinema, soonest next session first, with formats cheapest first', () => {
  const films = cinemaFilms(schedule, 'beachwalk', at('16:00'));
  assert.deepEqual(films.map(film => film.title), ['Avengers: Doomsday', 'Dune: Part Three', 'POK AME AME']);
  const dune = films.find(film => film.movieId === '2026/dune');
  assert.deepEqual(dune.formats, ['Reguler 2D', 'Premiere']);
  assert.equal(dune.lowestPrice, 40000);
  assert.equal(dune.next.time, '18:15', 'the next session across all of the film\'s formats');
});

test('a film whose sessions have all started goes last, with no next session', () => {
  const pok = cinemaFilms(schedule, 'beachwalk', at('16:00')).at(-1);
  assert.equal(pok.title, 'POK AME AME');
  assert.equal(pok.next, null);
  assert.equal(pok.lowestPrice, null, 'an unlisted price stays unknown, not zero');
});

test('only this cinema\'s screenings of films in the schedule count', () => {
  assert.deepEqual(cinemaFilms(schedule, 'galeria', at('16:00')).map(film => film.lowestPrice), [35000]);
  assert.ok(!cinemaFilms(schedule, 'beachwalk', at('16:00')).some(film => film.movieId === '2026/not-listed'));
  assert.deepEqual(cinemaFilms(schedule, 'no-such-cinema', at('16:00')), []);
  assert.deepEqual(cinemaFilms(null, 'beachwalk'), [], 'no schedule yet: nothing to list');
});

test('late at night every film is listed with no next session', () => {
  const films = cinemaFilms(schedule, 'beachwalk', at('23:30'));
  assert.equal(films.length, 3);
  assert.ok(films.every(film => film.next === null));
  assert.deepEqual(films.map(film => film.title), ['Avengers: Doomsday', 'Dune: Part Three', 'POK AME AME'], 'alphabetical when none is upcoming');
});

const K = require('./island_kit.cjs');
const mapSource = fs.readFileSync(path.join(__dirname, '..', 'island-map.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

test('a cinema\'s page lists today\'s movies, soonest first, rooms cheapest first, and each opens that movie', () => {
  const p = K.page('?cinema=icon-bali-xxi', {now:K.at('2026-12-18', '16:00')});
  const view = p.view();
  const blocks = K.findAll(view, node => K.hasClass(node, 'film-block'));
  assert.deepEqual(blocks.map(block => heading(block)), ['Avengers: Doomsday', 'Dune: Part Three'], 'soonest next session first');
  const avengers = blocks[0];
  const prices = K.byClass(avengers, 'price').map(node => Number(K.squash(node).replace(/\D/g, '')));
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b), 'rooms cheapest first');
  p.press('film:2026/avengers-doomsday');
  assert.equal(p.state.movie, '2026/avengers-doomsday', 'a movie opens');
  assert.equal(p.state.cinema, '', 'its cinemas, all of them');
  assert.deepEqual(p.effects.at(-1), ['opened'], 'as a new view');
});

test('a movie whose sessions here have all started goes last on the cinema page, with nothing marked next', () => {
  // Beachwalk XXI's last Dune starts 18:15; Avengers plays later.
  const p = K.page('?cinema=beachwalk-xxi', {now:K.at('2026-12-18', '19:00')});
  const blocks = K.findAll(p.view(), node => K.hasClass(node, 'film-block'));
  assert.deepEqual(blocks.map(block => heading(block)), ['Avengers: Doomsday', 'Dune: Part Three']);
  const dune = blocks.at(-1);
  assert.equal(K.byClass(dune, 'next').length, 0, 'nothing marked next');
  assert.match(K.squash(dune), /Done today/);
});

test('on phones the camera keeps the cinema you are reading inside the porthole, also with reduced motion', () => {
  const camera = mapSource.slice(mapSource.indexOf('function camera('), mapSource.indexOf('// ---------- phones'));
  assert.match(camera, /map\.easeTo\(\{center:cinema\.coordinates, zoom:13\.4, padding:\{top:0, bottom:stageHeight\(\) - PORTHOLE, left:0, right:0\}, duration, essential:true\}\)/,
    'centred in the porthole; essential, so reduced motion still moves the camera (without animation)');
  assert.match(camera, /const duration = animate && !reduceMotion\(\) \? 700 : 0;/);
});

test('choosing a movie on a cinema\'s page or in the new-movies notice moves keyboard focus to that movie\'s title', () => {
  assert.match(appSource, /opened:\(\) => \{ closeMapIfOpen\(\); toTop\(\); focusTitle\(\); \}/, 'every opened view focuses its title');
  const choose = appSource.slice(appSource.indexOf("window.addEventListener('cinema:choose-movie'"), appSource.indexOf('// Keep "next" times'));
  assert.match(choose, /act\.open\(\{movie:event\.detail, cinema:'', day:'today', experience:'', language:''\}\)/, 'a notice opens the movie on today, filters cleared');
  const p = K.page('?cinema=icon-bali-xxi&experience=big-seats&language=en');
  p.act.open({movie:'2026/avengers-doomsday', cinema:'', day:'today', experience:'', language:''});
  assert.equal(K.squash(K.byId(p.view(), 'view-title')), 'Avengers: Doomsday');
  assert.equal(K.byId(p.view(), 'view-title').props.tabindex, '-1', 'the title can hold focus');
});
