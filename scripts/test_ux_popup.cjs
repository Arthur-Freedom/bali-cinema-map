'use strict';
// A cinema lists the movies it shows today, from the saved schedule (showtimes.json). The map popup became the
// cinema's own page in the island redesign (18 Dec 2026): the same promises, on a real place page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const K = require('./island_kit.cjs');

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
const heading = block => K.squash(K.find(block, node => node.tag === 'h3')).replace(/\s*Compare ›$/, '');

// Exercise the cinema page itself, including missing prices and orphaned source rows.
function cinemaView(id, time = '16:00', today = schedule) {
  const cinemas = ['beachwalk','galeria'].map((name, i) => ({...K.realData().cinemas[i], id:name}));
  return K.page('?cinema=' + id, {data:K.realData({today, cinemas, nextDay:null}), now:at(time)}).view();
}
test('lists each movie once, soonest first, and each room cheapest first', () => {
  const blocks = K.byClass(cinemaView('beachwalk'), 'film-block');
  assert.deepEqual(blocks.map(heading), ['Avengers: Doomsday', 'Dune: Part Three', 'POK AME AME']);
  assert.deepEqual(K.byClass(blocks[1], 'room-name').map(K.squash), ['Regular 2D', 'Premiere 2D']);
  assert.deepEqual(K.byClass(blocks[1], 'price').map(K.squash), ['Rp40.000', 'Rp100.000']);
  assert.match(K.squash(blocks[1]), /18:15/);
});
test('a movie whose sessions have all started goes last, with no next session', () => {
  const pok = K.byClass(cinemaView('beachwalk'), 'film-block').at(-1);
  assert.equal(heading(pok), 'POK AME AME');
  assert.equal(K.byClass(pok, 'next').length, 0);
  assert.match(K.squash(pok), /Price not listed/);
});
test('only this cinema’s screenings of movies in the schedule count', () => {
  assert.match(K.squash(cinemaView('galeria')), /Rp35\.000/);
  assert.doesNotMatch(K.squash(cinemaView('beachwalk')), /Rp30\.000/);
  assert.deepEqual(K.byClass(cinemaView('no-such-cinema'), 'film-block'), []);
  assert.deepEqual(K.byClass(cinemaView('beachwalk','16:00',null), 'film-block'), []);
});
test('late at night every movie is listed alphabetically with no next session', () => {
  const view = cinemaView('beachwalk', '23:30');
  assert.deepEqual(K.byClass(view, 'film-block').map(heading), ['Avengers: Doomsday', 'Dune: Part Three', 'POK AME AME']);
  assert.equal(K.byClass(view, 'next').length, 0);
});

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
  assert.match(camera, /offset:\[0, \(PORTHOLE - stageHeight\(\)\) \/ 2\], duration, essential:true/,
    'the offset centers the cinema in the visible strip, including with reduced motion');
  assert.doesNotMatch(camera, /padding:\{top:0, bottom:stageHeight/,
    'camera padding would persist when widening the window or reopening the full map');
  assert.match(camera, /const duration = animate && !reduceMotion\(\) \? 700 : 0;/);
});

test('choosing a movie on a cinema\'s page or in the new-movies notice moves keyboard focus to that movie\'s title', () => {
  assert.match(appSource, /opened:\(\) => \{ closeMapIfOpen\(\); toTop\(\); focusTitle\(\); \}/, 'every opened view focuses its title');
  const choose = appSource.slice(appSource.indexOf("window.addEventListener('cinema:choose-movie'"), appSource.indexOf('// Keep "next" times'));
  assert.match(choose, /act\.open\(\{movie:event\.detail, cinema:'', day:'today', experience:'', format:'', language:''\}\)/, 'a notice opens the movie on today, filters cleared');
  const p = K.page('?cinema=icon-bali-xxi&experience=big-seats&language=en');
  p.act.open({movie:'2026/avengers-doomsday', cinema:'', day:'today', experience:'', language:''});
  assert.equal(K.squash(K.byId(p.view(), 'view-title')), 'Avengers: Doomsday');
  assert.equal(K.byId(p.view(), 'view-title').props.tabindex, '-1', 'the title can hold focus');
});
