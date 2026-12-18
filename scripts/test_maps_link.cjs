'use strict';
// A cinema's Google Maps button opens that cinema's place page, never a route (owner, 18 Dec 2026). In the island
// redesign it is on the cinema's own page, beside "Check listing ↗", which opens the source schedule.
// Google Maps URLs (documented): /maps/search/?api=1&query=…&query_place_id=… opens one place.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');

const cinemas = K.json('cinemas.json').cinemas;
const PLACE_ID = /^ChIJ[A-Za-z0-9_-]{23}$/;
const linksOn = p => K.findAll(p.view(), node => node.tag === 'a' && node.props.target === '_blank');

test('every cinema has a Google place ID, and no two share one', () => {
  for (const cinema of cinemas) assert.match(cinema.googlePlaceId || '', PLACE_ID, `${cinema.name} needs a googlePlaceId`);
  assert.equal(new Set(cinemas.map(cinema => cinema.googlePlaceId)).size, cinemas.length);
});

for (const state of [
  {label:'with the saved schedule and a starting point', query:'&from=kuta', data:K.realData()},
  {label:'without the schedule or a starting point', query:'', data:K.realData({today:null, nextDay:null})},
]) {
  test(`the Google Maps button opens the cinema's place, not a route (${state.label})`, () => {
    for (const cinema of cinemas) {
      const links = linksOn(K.page(`?cinema=${cinema.id}${state.query}`, {data:state.data}));
      const maps = links.filter(link => /google\./.test(link.props.href));
      assert.equal(maps.length, 1, `${cinema.name}: one Google Maps link`);
      const [link] = maps;
      assert.equal(K.squash(link), 'Google Maps');
      const url = new URL(link.props.href);
      assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
      assert.equal(url.searchParams.get('api'), '1');
      assert.equal(url.searchParams.get('query'), cinema.name);
      assert.equal(url.searchParams.get('query_place_id'), cinema.googlePlaceId);
      for (const routeParam of ['origin', 'destination', 'travelmode']) assert.equal(url.searchParams.has(routeParam), false, routeParam);
      assert.equal(link.props.rel, 'noopener');
      const listing = links.find(item => K.squash(item) === 'Check listing ↗');
      assert.equal(listing?.props.href, cinema.scheduleUrl, `${cinema.name}: Check listing opens the source schedule`);
    }
  });
}

test('a cinema list cached from before the place IDs still opens a place search, with no broken ID', () => {
  const {googlePlaceId, ...older} = cinemas[0];
  const data = K.realData({cinemas:[older, ...cinemas.slice(1)]});
  const [link] = linksOn(K.page(`?cinema=${older.id}`, {data})).filter(item => /google\./.test(item.props.href));
  const url = new URL(link.props.href);
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
  assert.equal(url.searchParams.get('query'), older.name);
  assert.equal(url.searchParams.has('query_place_id'), false);
});

test('no page text offers Directions or a route', () => {
  const code = ['app.js', 'island-views.js', 'island-map.js', 'island-state.js'].map(K.read).join('\n');
  assert.doesNotMatch(code, /maps\/dir|destination=/, 'nothing builds route links');
  assert.doesNotMatch(code.replace(/\/\/.*$/gm, ''), /Directions/, 'no Directions text');
  assert.doesNotMatch(K.read('index.html'), /Directions/, 'index.html text');
});
