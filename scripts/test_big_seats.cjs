'use strict';
// "I just want the big cinema rooms with big chairs" (owner, 18 Dec 2026). The filter offers that goal directly,
// across chains, instead of making people remember which brand word (Premiere, VIP, Executive) means big seats.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');
const {matchesMovieType, summarizeMovies, SEAT_KINDS, SEAT_ROOMS} = K.U;

const html = K.read('index.html');
// The one list of names that read inside a sentence ("No listings in big seats"), in island-state.js.
const names = K.S.EXPERIENCES;
// Every Seats & screen chip: Any, the kinds, and (once Big seats is picked) each chain's big-seat room.
const bigSeatRooms = Object.keys(SEAT_ROOMS).filter(room => SEAT_ROOMS[room] === 'big-seats');
const choices = ['', ...Object.keys(SEAT_KINDS), ...bigSeatRooms];

// Real format names from the saved schedules (Dec 2026), one per room type.
const BIG_SEATS = ['Premiere 2D', 'VIP 2D', 'Executive'];
const NOT_BIG_SEATS = ['IMAX 2D', 'Reguler 2D', 'Regular 2D', 'Regular 3D', 'Regular - (Magnify8) 2D', 'Regular 2D,3D,Atmos', 'Deluxe'];

test('"Big seats" matches the recliner and armchair rooms of every chain, and nothing else', () => {
  for (const format of BIG_SEATS) assert.equal(matchesMovieType(format, 'big-seats'), true, format);
  for (const format of NOT_BIG_SEATS) assert.equal(matchesMovieType(format, 'big-seats'), false, format);
});

// Every format name published from Oct to Dec 2026 (143 schedule versions). XXI spells its standard room "Reguler"
// (Indonesian) at some cinemas: "Regular seats" hid 7 of 12 cinemas for Avengers: Doomsday until 18 Dec 2026.
const REGULAR_SEATS = ['Regular 2D', 'Reguler 2D', 'Deluxe', 'Regular 3D', 'Regular - (Magnify8) 2D', 'Regular 2D,3D,Atmos', 'Regular 2D,Atmos,', 'Regular 2D,Atmos'];
const NOT_REGULAR = ['Premiere 2D', 'Premiere', 'VIP 2D', 'Executive', 'IMAX 2D', 'IMAX 3D Film', 'Special Film'];

test('"Regular seats" matches the standard room of every chain, in either spelling, and nothing else', () => {
  for (const format of REGULAR_SEATS) assert.equal(matchesMovieType(format, 'regular'), true, format);
  for (const format of NOT_REGULAR) assert.equal(matchesMovieType(format, 'regular'), false, format);
  assert.equal(matchesMovieType('Premiere', 'big-seats'), true, 'Premiere without "2D" is still big seats');
  assert.equal(matchesMovieType('IMAX 3D Film', 'imax'), true);
});

test('the filter leads with the goal and names each chain beside its room', () => {
  const seats = K.find(K.page('?movie=2026/dune-messiah&experience=big-seats').view(), node => node.props.role === 'group' && node.props['aria-labelledby'] === 'seats-label');
  assert.equal(K.squash(K.byId(seats, 'seats-label')), 'Seats & screen');
  assert.deepEqual(K.chips(seats).map(chip => K.squash(chip).replace(/\s*\d+$/, '')), ['Any', 'Big seats', 'Big screen · IMAX', 'Regular seats',
    'XXI Premiere', 'Cinépolis VIP', 'Denpasar Cineplex Executive'], 'the plain kinds first, then each chain\'s own room name');
  assert.deepEqual(Object.keys(SEAT_KINDS).slice(0, 3), ['big-seats', 'imax', 'regular'], 'Big seats comes first; chain rooms only after it is picked');
  assert.equal(SEAT_KINDS.imax, 'Big screen', 'IMAX is a screen, not a seat');
  assert.deepEqual(bigSeatRooms, ['premiere', 'vip', 'executive']);
  assert.deepEqual(bigSeatRooms.map(room => names[room]), ['XXI Premiere', 'Cinépolis VIP', 'Denpasar Cineplex Executive']);
  assert.equal(names.premium, undefined, 'the old "Premiere, VIP or IMAX" mix is gone: it put IMAX\'s normal seats in and left Executive\'s armchairs out');
});

test('every choice reads well inside a sentence (summary, empty state)', () => {
  for (const value of choices) assert.ok(names[value], `${value || 'Any'} needs a name in EXPERIENCES`);
  assert.equal(names['big-seats'], 'big seats');
  const p = K.page('?movie=2026/dune-messiah&experience=imax');
  assert.match(K.squash(p.view()), /No listing in big-screen rooms in the saved schedule; the movie may play in other rooms\./, 'the not-listed line reads as a sentence');
});

test('old links to the "premium" mix open Big seats', () => {
  const p = K.page('?movie=2026/dune-messiah&experience=premium');
  assert.equal(p.state.experience, 'big-seats');
  assert.ok(K.pressed(K.chip(p.view(), 'Big seats')), 'the Big seats chip is lit');
});

test('with no movie picked, Big seats lists only the movies that play in big seats', () => {
  const movies = [{id: 'm/big', title: 'In a recliner'}, {id: 'm/imax', title: 'Only IMAX'}, {id: 'm/plain', title: 'Only regular'}];
  const screenings = [
    {movieId: 'm/big', cinemaId: 'claude-test-a', format: 'Premiere 2D', price: 100000, times: ['21:00']},
    {movieId: 'm/big', cinemaId: 'claude-test-b', format: 'Executive', price: 30000, times: ['19:00']},
    {movieId: 'm/imax', cinemaId: 'claude-test-a', format: 'IMAX 2D', price: 55000, times: ['20:00']},
    {movieId: 'm/plain', cinemaId: 'claude-test-a', format: 'Reguler 2D', price: 40000, times: ['18:00']},
  ];
  const listed = summarizeMovies(movies, screenings, '2026-12-18', Date.parse('2026-12-18T08:00:00+08:00'), 'big-seats');
  assert.deepEqual(listed.map(item => [item.movie.title, item.venues, item.lowest]), [['In a recliner', 2, 30000]]);
});

test('the room guide links in Settings keep the 44 px tap area', () => {
  const css = K.read('style.css');
  assert.match(css, /\.settings-menu dd a,[^{]*\{\s*padding-block: 14px;/);
});
