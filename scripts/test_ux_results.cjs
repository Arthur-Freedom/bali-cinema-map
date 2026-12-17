// Guards the grouped Compare results and the film overview shown before a film is picked.
// PAGE_ROOT=<dir> runs the same checks against another copy of the site.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.env.PAGE_ROOT || path.join(__dirname, '..');
const {groupOffersByCinema, summarizeMovies} = require(path.join(root, 'showtime-utils.js'));

const date = '2026-12-17';
const at = time => Date.parse(`${date}T${time}:00+08:00`);
const kuta = {id:'kuta', name:'Cinépolis Lippo Mall Kuta'}, sunset = {id:'sunset', name:'Cinépolis Lippo Plaza Sunset'}, galeria = {id:'galeria', name:'Galeria XXI'};
const offer = (cinema, format, price, nextTime) => ({cinemaId:cinema.id, cinema, format, price, next:nextTime ? {time:nextTime, start:at(nextTime)} : null});
// Like Avengers: Doomsday on 17 Dec: one cinema lists the film in three formats.
const offers = [
  offer(kuta, 'Premiere', 75000, '19:00'), offer(sunset, 'Regular 2D', 30000, '15:30'),
  offer(kuta, 'Regular 2D', 25000, '20:30'), offer(galeria, 'Regular 2D', 40000, null), offer(kuta, 'IMAX 2D', 60000, '14:00'),
];

test('each cinema appears once, with all its formats, cheapest first', () => {
  const groups = groupOffersByCinema(offers, 'price');
  assert.deepEqual(groups.map(group => group.cinema.id), ['kuta', 'sunset', 'galeria'], 'cinemas by their lowest price');
  assert.deepEqual(groups[0].offers.map(o => o.format), ['Regular 2D', 'IMAX 2D', 'Premiere']);
  assert.equal(groups[0].lowest, 25000);
  assert.equal(groups.reduce((sum, group) => sum + group.offers.length, 0), offers.length, 'no offer is lost');
});

test('sorting by time orders cinemas by their soonest session; cinemas with none come last', () => {
  const groups = groupOffersByCinema(offers, 'time');
  assert.deepEqual(groups.map(group => group.cinema.id), ['kuta', 'sunset', 'galeria']);
  assert.deepEqual(groups[0].offers.map(o => o.next.time), ['14:00', '19:00', '20:30'], 'formats by next session');
  assert.equal(groups[2].next, null);
});

test('distance and name sorts work at the cinema level', () => {
  const km = {kuta:9, sunset:2, galeria:5};
  assert.deepEqual(groupOffersByCinema(offers, 'distance', cinema => km[cinema.id]).map(group => group.cinema.id), ['sunset', 'galeria', 'kuta']);
  assert.deepEqual(groupOffersByCinema(offers, 'name').map(group => group.cinema.id), ['kuta', 'sunset', 'galeria']);
});

test('the film overview lists each film once with venues, lowest price and next session, most venues first', () => {
  const movies = [{id:'small', title:'Pok Ame Ame'}, {id:'big', title:'Avengers: Doomsday'}, {id:'none', title:'Not showing'}];
  const screenings = [
    {movieId:'big', cinemaId:'kuta', format:'Regular 2D', price:25000, times:['14:30', '20:30']},
    {movieId:'big', cinemaId:'kuta', format:'IMAX 2D', price:60000, times:['16:00']},
    {movieId:'big', cinemaId:'sunset', format:'Regular 2D', price:30000, times:['13:00']},
    {movieId:'small', cinemaId:'galeria', format:'Regular 2D', price:null, times:['12:00']},
  ];
  const items = summarizeMovies(movies, screenings, date, at('15:00'));
  assert.deepEqual(items.map(item => [item.movie.id, item.venues, item.lowest, item.next?.time ?? null]),
    [['big', 2, 25000, '16:00'], ['small', 1, null, null]], 'a film without listings is left out; past sessions are not next');
  assert.deepEqual(summarizeMovies(movies, screenings, date, at('15:00'), 'imax').map(item => [item.movie.id, item.venues, item.lowest]),
    [['big', 1, 60000]], 'the format filter applies');
});
