'use strict';
// A cinema's popup lists the films it shows today, from the saved schedule (showtimes.json).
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

test('the map popup lists today\'s films and opens a film in Compare', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const label = app.slice(app.indexOf('function renderMapLabel('), app.indexOf('function distance('));
  assert.match(label, /cinemaFilmList\(cinema\)/, 'the popup includes the film list');
  assert.match(app, /function cinemaFilmList\(c\) \{[^]*?cinemaFilms\(showtimes, c\.id\)/, 'the film list is built from the saved schedule');
  assert.match(app, /dispatchEvent\(new CustomEvent\('cinema:choose-movie'/, 'a film opens in Compare');
});
