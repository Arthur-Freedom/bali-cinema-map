'use strict';
// The deploy minifies the site's own files (scripts/minify_site.cjs). These tests run that same step on a copy and
// prove three things: the workflow really runs it, the minified code behaves like the sources on the real schedule,
// and the first visit stays within its size budget (a slow-4G phone pays ~5 ms per compressed kB).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const {minifySite, FILES} = require('./minify_site.cjs');

const root = path.join(__dirname, '..');
// Compressed kB of the site's own files after minifying. Raise it only on purpose, with a measured page-speed reason.
// 18 Dec 2026, morning: ~32 kB of seven files (unminified ~49 kB), budget 36.
// 18 Dec 2026, Island: 38.7 kB of ten files (the views, the map module and the clock are new), budget 40. What the
// first paint waits for still fell (below): MapLibre's 9 kB stylesheet left <head>, so it went from 40.6 to 38.1 kB.
// The page-speed runs of that day (README "Page speed") show first paint and the filled list no slower than before.
const BUDGET_KB = 40;
const CRITICAL_KB = 40;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcm-minify-'));
for (const name of FILES) fs.copyFileSync(path.join(root, name), path.join(dir, name));
minifySite(dir);
const gzipKB = file => zlib.gzipSync(fs.readFileSync(file), {level: 6}).length / 1024;
test.after(() => fs.rmSync(dir, {recursive: true, force: true}));

test('the deploy minifies the packaged files after copying them, never the sources', () => {
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8');
  const packaging = workflow.slice(workflow.indexOf('- name: Package public files'), workflow.indexOf('path: _site'));
  const copy = packaging.indexOf('cp index.html'), minify = packaging.indexOf('node scripts/minify_site.cjs _site');
  assert.ok(copy >= 0, 'the package step copies the site files');
  assert.ok(minify > copy, 'the package step minifies _site after copying into it');
  for (const name of FILES) assert.match(packaging, new RegExp(`\\b${name.replace('.', '\\.')}\\b`), `${name} is packaged`);
});

test('every minified file is smaller and every script still parses', () => {
  for (const name of FILES) {
    const before = fs.statSync(path.join(root, name)).size, after = fs.statSync(path.join(dir, name)).size;
    assert.ok(after < before, `${name}: ${after} B is not smaller than ${before} B`);
    if (name.endsWith('.js')) assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.join(dir, name), 'utf8'), {filename: name}), name);
  }
  assert.match(fs.readFileSync(path.join(dir, 'app.js'), 'utf8'), /Cinépolis|·/, 'text stays UTF-8, not \\u escapes');
});

test('the deployed map uses the same prepared basemap without shipping the style transform', () => {
  const js = fs.readFileSync(path.join(dir, 'island-map.js'), 'utf8');
  const style = JSON.parse(fs.readFileSync(path.join(dir, 'vendor/island.json'), 'utf8'));
  assert.deepEqual(style, require('../island-map.js').restyle(require('../vendor/positron.json')));
  assert.match(js, /vendor\/island\.json/);
  assert.doesNotMatch(js, /vendor\/positron|landcover_wood/);
});

test('the minified schedule helpers give the same answers as the sources on the real schedule', () => {
  const source = require('../showtime-utils.js');
  // Run the public build as browser scripts, in load order, with no CommonJS hooks.
  const browser = {};
  for (const name of ['showtime-utils.js', 'island-state.js', 'island-views.js']) {
    const script = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.doesNotMatch(script, /module\.exports|require\(/, name);
    vm.compileFunction(script, ['window'], {filename:name})(browser);
  }
  assert.equal(typeof browser.CinemaViews.renderView, 'function');
  const minified = browser.CinemaShowtimes;
  const schedule = JSON.parse(fs.readFileSync(path.join(root, 'showtimes.json'), 'utf8'));
  const formats = [...new Set(schedule.screenings.map(s => s.format)), 'Reguler 2D', 'Premiere', 'IMAX 3D Film', 'Special Film'];
  const kinds = ['', 'big-seats', 'imax', 'regular', 'premiere', 'vip', 'executive', 'premium', 'deluxe'];
  for (const format of formats) for (const kind of kinds)
    assert.equal(minified.matchesMovieType(format, kind), source.matchesMovieType(format, kind), `${format} / ${kind}`);
  const now = Date.parse(`${schedule.date}T15:00:00+08:00`);
  for (const kind of ['', 'big-seats', 'regular']) {
    assert.deepEqual(minified.summarizeMovies(schedule.movies, schedule.screenings, schedule.date, now, kind),
      source.summarizeMovies(schedule.movies, schedule.screenings, schedule.date, now, kind), `summarizeMovies ${kind || 'any'}`);
  }
  const {cinemas} = JSON.parse(fs.readFileSync(path.join(root, 'cinemas.json'), 'utf8'));
  const movie = schedule.screenings[0].movieId;
  // The same offers app.js builds: each with its next session and its cinema.
  const offers = schedule.screenings.filter(s => s.movieId === movie)
    .map(s => ({...s, next: source.nextShowtime(schedule.date, s.times, now), cinema: cinemas.find(c => c.id === s.cinemaId)}))
    .filter(s => s.cinema);
  assert.ok(offers.length > 1, 'the real schedule gives several offers to sort');
  for (const sort of ['price', 'time', 'name'])
    assert.deepEqual(JSON.parse(JSON.stringify(minified.groupOffersByCinema(offers, sort))), JSON.parse(JSON.stringify(source.groupOffersByCinema(offers, sort))), sort);
});

test(`the first visit's own scripts and stylesheet stay within ${BUDGET_KB} kB compressed`, () => {
  const total = FILES.reduce((sum, name) => sum + gzipKB(path.join(dir, name)), 0);
  assert.ok(total <= BUDGET_KB, `${total.toFixed(1)} kB compressed is over the ${BUDGET_KB} kB budget`);
});

// What first paint and the filled list wait for: every stylesheet and script <head> names, as deployed (the site's
// own files minified). MapLibre and its stylesheet are not in <head>: app.js asks for them after the list renders.
test(`everything in <head> (what the first screen waits for) stays within ${CRITICAL_KB} kB compressed`, () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const local = [...head.matchAll(/<(?:link[^>]*rel="stylesheet"[^>]*href|script[^>]*src)="([^"]+)"/g)].map(match => match[1])
    .filter(url => !/^(?:[a-z]+:)?\/\//i.test(url)).map(url => url.replace(/^\.\//, '').replace(/[?#].*$/, ''));
  assert.ok(local.includes('style.css') && local.includes('app.js'), 'found the stylesheet and scripts in <head>');
  const external = [...head.matchAll(/<(?:link[^>]*rel="stylesheet"[^>]*href|script[^>]*src)="((?:https?:)?\/\/[^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(external, [], 'nothing from another host in <head>');
  const total = local.reduce((sum, name) => sum + gzipKB(FILES.includes(name) ? path.join(dir, name) : path.join(root, name)), 0);
  assert.ok(total <= CRITICAL_KB, `${total.toFixed(1)} kB compressed in <head> is over ${CRITICAL_KB} kB`);
});
