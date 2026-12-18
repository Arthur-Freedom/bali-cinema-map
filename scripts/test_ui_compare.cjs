'use strict';
// Compare UI review (18 Dec 2026): one notice about the saved day, honest language wording,
// "movie" and "cinema" in every visible string, and touch-sized controls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const utils = require('../showtime-utils.js');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

function functionSource(name) {
  const at = app.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `app.js should define ${name}`);
  let depth = 0;
  for (let i = app.indexOf('{', at); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(at, i + 1);
  }
  throw new Error('unbalanced braces');
}
const element = () => ({
  hidden: false, textContent: '', classes: new Set(), children: [], dataset: {},
  classList: {toggle(name, on) { on ? this.owner.classes.add(name) : this.owner.classes.delete(name); }},
  // Like the DOM: appending a node already inside moves it to the end.
  append(...nodes) { this.children = this.children.filter(node => !nodes.includes(node)).concat(nodes); },
  replaceChildren(...nodes) { this.children = nodes; this.textContent = ''; },
  setAttribute() {},
});
const fakeElement = () => { const e = element(); e.classList.owner = e; return e; };

test('the saved-day notice: yesterday says so plainly, today only once every session has started', () => {
  const {scheduleNotice} = utils;
  assert.equal(scheduleNotice('2026-12-17', '2026-12-17'), '', 'today with sessions to come: no notice');
  assert.equal(scheduleNotice('2026-12-17', '2026-12-17', {allStarted: true, subject: ' for this movie'}),
    'All of today’s sessions for this movie have started. Tomorrow’s listings usually arrive around 07:17 WITA.');
  for (const allStarted of [true, false]) {
    assert.equal(scheduleNotice('2026-12-17', '2026-12-18', {allStarted}),
      'These are yesterday’s listings (17 Dec). Today’s usually arrive around 07:17 WITA.', 'after midnight, before the 07:17 refresh');
  }
  assert.equal(scheduleNotice('2026-12-14', '2026-12-18'), 'These are saved listings for 14 Dec, not today’s.');
  assert.equal(utils.listingsName('2026-12-17', '2026-12-18'), 'Yesterday’s listings');
  assert.equal(utils.listingsName('2026-12-17', '2026-12-17'), 'Today’s listings');
  assert.equal(utils.listingsName('2026-12-14', '2026-12-18'), 'Listings for 14 Dec');
});

function notice(listingDate, compareDay, today = '2026-12-18') {
  const nodes = {nightNotice: fakeElement(), nightText: fakeElement(), showPast: fakeElement(), seeNextDay: fakeElement()};
  const scope = {...nodes, compareDay, listing: {date: listingDate}, scheduleNotice: utils.scheduleNotice, baliToday: () => today,
    nextOffer: () => ({label: 'Today', movieIds: ['a', 'b']}), movieCount: n => `${n} ${n === 1 ? 'movie' : 'movies'}`};
  const show = new Function(...Object.keys(scope), `${functionSource('nextDayButtonText')}\n${functionSource('showNightNotice')}\nreturn showNightNotice;`)(...Object.values(scope));
  return {show, ...nodes};
}

test('after midnight Compare shows ONE warm notice, leading with today’s early listings', () => {
  assert.doesNotMatch(html, /snapshot-warning/, 'no second notice in the page');
  assert.doesNotMatch(app, /snapshot-warning/, 'nothing fills a second notice');
  const n = notice('2026-12-17', 'today');
  n.show(true, ' for this movie', 'Show yesterday’s sessions (12 cinemas)');
  assert.equal(n.nightNotice.hidden, false);
  assert.equal(n.nightText.textContent, 'These are yesterday’s listings (17 Dec). Today’s usually arrive around 07:17 WITA.');
  assert.ok(n.nightNotice.classes.has('is-stale'), 'the warm tone marks listings that are not today’s');
  assert.deepEqual(n.nightNotice.children, [n.nightText, n.seeNextDay, n.showPast], 'today’s early listings come first');
  assert.equal(n.seeNextDay.textContent, 'See today’s early listings (2 movies)');
  const filtered = notice('2026-12-17', 'today');
  filtered.show(false);
  assert.equal(filtered.nightNotice.hidden, false, 'even with no rows to show, yesterday’s listings are flagged');
  assert.equal(filtered.showPast.hidden, true);
});

test('today’s notice keeps its neutral tone, and early listings carry no notice', () => {
  const tonight = notice('2026-12-17', 'today', '2026-12-17');
  tonight.show(true, ' for this movie', 'Show today’s past sessions (12 cinemas)');
  assert.ok(!tonight.nightNotice.classes.has('is-stale'));
  assert.deepEqual(tonight.nightNotice.children, [tonight.nightText, tonight.showPast, tonight.seeNextDay]);
  const daytime = notice('2026-12-17', 'today', '2026-12-17');
  daytime.show(false);
  assert.equal(daytime.nightNotice.hidden, true, 'sessions still to come: no notice');
  const early = notice('2026-12-18', 'tomorrow', '2026-12-17');
  early.show(false);
  assert.equal(early.nightNotice.hidden, true, 'tomorrow has its own caption instead');
});

test('the language line links to each source that can report it, and to no other site', () => {
  const meta = fakeElement(), info = fakeElement();
  const document = {getElementById: id => (id === 'movie-meta' ? meta : null), createTextNode: text => ({text}), createElement: () => fakeElement()};
  const scope = {document, movieLanguageInfo: info, NO_LANGUAGE: 'Language not listed', movieLanguage: {value: ''},
    movieLanguageCodes: utils.movieLanguageCodes, languageName: utils.languageName, URL};
  const render = new Function(...Object.keys(scope), `${functionSource('renderMovieLanguage')}\nreturn renderMovieLanguage;`)(...Object.values(scope));
  const sources = [['CGV', 'https://www.cgv.id/en/movies/info/26082500'], ['Wikidata', 'https://www.wikidata.org/wiki/Q113244839'],
    ['Wikipedia', 'https://en.wikipedia.org/wiki/Avengers:_Doomsday'], ['Wikipedia', 'https://id.wikipedia.org/wiki/Avengers:_Doomsday'],
    ['LSF', 'https://lsf.go.id/en/film/dune-part-three/1755']];
  for (const [sourceName, sourceUrl] of sources) {
    render({title: 'CLAUDE-TEST Avengers', languageInfo: {status: 'verified', codes: ['en'], sourceName, sourceUrl}});
    const link = info.children[1];
    assert.equal(link.href, sourceUrl, `${sourceName} is linked`);
    assert.equal(link.textContent, 'English ↗');
    assert.equal(link.title, `Language reported by ${sourceName}`);
  }
  render({title: 'CLAUDE-TEST Avengers', languageInfo: {status: 'verified', codes: ['en'], sourceName: 'CGV', sourceUrl: 'https://cgv.id.evil.example/x'}});
  assert.deepEqual(info.children.map(node => node.text ?? node.textContent), ['Language: ', 'English'], 'an unknown host is not linked');
});

test('a movie with no reported language says "Language not listed", in the line and the filter', () => {
  const meta = fakeElement(), info = fakeElement();
  const document = {getElementById: id => (id === 'movie-meta' ? meta : null), createTextNode: text => ({text}), createElement: () => fakeElement()};
  const scope = {document, movieLanguageInfo: info, NO_LANGUAGE: 'Language not listed', movieLanguage: {value: ''},
    movieLanguageCodes: utils.movieLanguageCodes, languageName: utils.languageName, URL};
  const render = new Function(...Object.keys(scope), `${functionSource('renderMovieLanguage')}\nreturn renderMovieLanguage;`)(...Object.values(scope));
  render({title: 'CLAUDE-TEST unknown', languageInfo: {status: 'unavailable'}});
  assert.equal(meta.hidden, false);
  assert.equal(info.textContent, 'Language not listed');
  render({title: 'CLAUDE-TEST known', languageInfo: {status: 'verified', codes: ['id']}});
  assert.deepEqual(info.children.map(node => node.text ?? node.textContent), ['Language: ', 'Indonesian']);
  render(null);
  assert.equal(meta.hidden, true, 'no movie: no line');
  assert.match(app, /const NO_LANGUAGE = 'Language not listed';/);
  assert.match(functionSource('updateLanguageChoices'), /new Option\(NO_LANGUAGE, 'unknown'\)/, 'the filter uses the same words');
  assert.doesNotMatch(app, /'Unknown'|Language unknown|Spoken language: /, 'no "Unknown" left');
});

test('the "Language not listed" filter explains which language a hidden movie has', () => {
  const byId = {'comparison-empty': fakeElement(), 'comparison-empty-text': fakeElement()};
  const reset = fakeElement();
  const scope = {document: {getElementById: id => byId[id]}, comparisonReset: reset,
    movieLanguage: {value: 'unknown', selectedOptions: [{textContent: 'Language not listed'}]},
    selectedExperience: () => ({textContent: 'IMAX'}), movieLanguageCodes: utils.movieLanguageCodes, languageName: utils.languageName};
  const render = new Function(...Object.keys(scope), `${functionSource('renderExcluded')}\nreturn renderExcluded;`)(...Object.values(scope));
  render({title: 'POK AME AME', languageInfo: {status: 'verified', codes: ['id']}}, 0, 1, false);
  assert.equal(byId['comparison-empty-text'].textContent, 'POK AME AME has a listed language: Indonesian.');
  assert.equal(reset.textContent, 'Show any language');
});

// Visible strings: literals with a space or a capital letter (class names and ids have neither).
function visibleStrings(source) {
  const literals = [...source.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map(m => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, ' '));
  return literals.filter(text => / |^[A-Z]/.test(text));
}
test('every visible string in Compare says "movie" and "cinema", never "film" or "venue"', () => {
  const names = ['renderComparison', 'renderFilmOverview', 'venueCell', 'renderExcluded', 'nextDayButtonText', 'showNightNotice',
    'updateMovieChoices', 'renderMovieLanguage', 'updateLanguageChoices', 'resolveDay', 'loadMovies'];
  const strings = names.flatMap(name => visibleStrings(functionSource(name)));
  assert.ok(strings.length > 30, `found ${strings.length} visible strings`);
  for (const text of strings) assert.doesNotMatch(text, /\b(?:films?|venues?|studio)\b/i, text);
  const compare = html.slice(html.indexOf('<section id="movie-finder"'), html.indexOf('</main>'));
  const visible = compare.replace(/<(?:[^>"]|"[^"]*")*>/g, ' ') + [...compare.matchAll(/aria-label="([^"]*)"/g)].map(m => m[1]).join(' ');
  assert.doesNotMatch(visible, /\b(?:films?|venues?|studio)\b/i);
  assert.match(compare, /<th scope="col">Seats &amp; screen<\/th>/, 'the column has the Seats & screen filter\'s name');
});

test('Compare controls are touch-sized and the language and source share one sentence', () => {
  const rule = selector => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf('}', at)); };
  assert.match(rule('.day-switch button'), /min-height: var\(--control-h\)/);
  assert.match(rule('.unlisted-venues summary'), /padding: calc\(\(var\(--control-h\) - 1\.5em\) \/ 2\) 0/);
  assert.match(rule('.sort-hint button'), /min-height: var\(--control-h\)/);
  // Without it the Sort row keeps the select's natural width and pushes the page 50px wide at 320-360px.
  assert.match(rule('.comparison-sort'), /min-width: 0;/, 'the Sort row can shrink on narrow phones');
  // An inline link at 13px text is 17px tall; vertical padding grows its tap box past 24px without moving the line.
  assert.match(rule('.movie-meta a'), /padding-block: var\(--space-1\);/, 'the JadwalNonton link is a 24px inline target');
  assert.match(html, /<p id="movie-meta" class="movie-meta" hidden><span id="movie-language-info"[^>]*><\/span><span class="meta-separator" aria-hidden="true"> · <\/span><a id="movie-source"[^>]*>JadwalNonton listing ↗<\/a><\/p>/,
    'the source link sits inside the language sentence, so it is an inline text link');
  assert.match(css, /@media \(min-width: 861px\) \{\s*\.comparison-note \{\s*display: none;/, 'wide screens: the column headers say it already');
});

test('the price range never breaks at its dash, and an empty result hides Sort and the price note', () => {
  assert.match(functionSource('renderComparison'), /'–\\u2060'/);
  assert.match(functionSource('renderComparison'), /getElementById\('comparison-sort'\)\.hidden = !offers\.length/);
  assert.match(functionSource('renderComparison'), /comparisonNote\.hidden = !showRows \|\| !groups\.length/);
});
