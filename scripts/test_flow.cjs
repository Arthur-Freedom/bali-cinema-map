'use strict';
// Flow fixes from the newcomer test (18 Dec 2026):
// 1. "Choose on map" from Compare's Nearest hint brings the person back to the same comparison
//    once the point is set, and on Cancel or Escape without changing anything.
// 2. A language filter keeps movies whose language no source lists yet, marked as not listed,
//    instead of hiding them (Avengers: Doomsday vanished under English).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const utils = require('../showtime-utils.js');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');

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

// A <select> the way the DOM does it: options inside an <optgroup> are still in select.options,
// and setting value selects them.
class FakeOption { constructor(text, value) { this.textContent = text; this.value = value; } }
function fakeOptgroup() { return {tag: 'optgroup', label: '', children: [], append(...nodes) { this.children.push(...nodes); }}; }
function fakeSelect() {
  let children = [], value = '';
  const flat = () => children.flatMap(node => (node.tag === 'optgroup' ? node.children : [node]));
  return {
    disabled: false,
    get children() { return children; },
    get options() { return flat(); },
    replaceChildren(...nodes) { children = nodes; value = flat()[0]?.value ?? ''; },
    add(node) { children.push(node); },
    get value() { return value; },
    set value(next) { value = flat().some(option => option.value === next) ? next : ''; },
  };
}

const english = {id: 'test/english', title: 'CLAUDE-TEST English Movie', languageInfo: {status: 'verified', codes: ['en']}};
const unlisted = {id: 'test/unlisted', title: 'CLAUDE-TEST Language Not Listed', languageInfo: {status: 'unavailable'}};
const indonesian = {id: 'test/indonesian', title: 'CLAUDE-TEST Indonesian Movie', languageInfo: {status: 'verified', codes: ['id']}};
const listing = {date: '2026-12-18', movies: [english, unlisted, indonesian],
  screenings: [english, unlisted, indonesian].map(movie => ({movieId: movie.id, cinemaId: 'claude-test-cinema', format: 'Regular 2D', price: 30000, times: ['20:00']}))};

function pickerFor(language) {
  const movieSelect = fakeSelect(), movieDataStatus = {textContent: ''};
  const scope = {listing, compareDay: 'today', movieSelect, movieLanguage: {value: language}, movieDataStatus,
    matchesMovieType: utils.matchesMovieType, matchesMovieLanguage: utils.matchesMovieLanguage, languageFilterKeeps: utils.languageFilterKeeps,
    NO_LANGUAGE: 'Language not listed', Option: FakeOption, document: {createElement: tag => (tag === 'optgroup' ? fakeOptgroup() : null)},
    movieExperience: () => ''};
  const update = new Function(...Object.keys(scope), `${functionSource('updateMovieChoices')}\nreturn updateMovieChoices;`)(...Object.values(scope));
  update('');
  return {movieSelect, movieDataStatus};
}

test('a language filter keeps movies whose language is not listed yet, and only those it cannot rule out', () => {
  assert.equal(typeof utils.languageFilterKeeps, 'function', 'showtime-utils.js exports languageFilterKeeps');
  assert.equal(utils.languageFilterKeeps(unlisted, 'en'), true, 'not listed may well be English');
  assert.equal(utils.languageFilterKeeps(english, 'en'), true);
  assert.equal(utils.languageFilterKeeps(indonesian, 'en'), false, 'a listed other language rules it out');
  assert.equal(utils.languageFilterKeeps(unlisted, 'unknown'), true);
  assert.equal(utils.languageFilterKeeps(english, 'unknown'), false, '"Language not listed" still shows only those movies');
  assert.equal(utils.languageFilterKeeps(indonesian, ''), true);
  // Confirming a language is unchanged: never from subtitles, titles or a missing record.
  assert.equal(utils.matchesMovieLanguage(unlisted, 'en'), false);
});

test('under English the picker lists English movies, then "Language not listed yet" movies in their own group', () => {
  const {movieSelect, movieDataStatus} = pickerFor('en');
  const top = movieSelect.children.filter(node => node.tag !== 'optgroup').map(option => option.value);
  assert.deepEqual(top, ['', 'test/english'], 'listed-language movies first, never the unlisted one among them');
  const group = movieSelect.children.find(node => node.tag === 'optgroup');
  assert.ok(group, 'an optgroup holds the movies whose language is not listed');
  assert.equal(group.label, 'Language not listed yet');
  assert.deepEqual(group.children.map(option => option.textContent), ['CLAUDE-TEST Language Not Listed']);
  assert.ok(!movieSelect.options.some(option => option.value === 'test/indonesian'), 'a listed other language stays out');
  movieSelect.value = 'test/unlisted';
  assert.equal(movieSelect.value, 'test/unlisted', 'the unlisted movie can be picked');
  assert.match(movieDataStatus.textContent, /^2 movies/);
});

test('without a language filter the picker has no extra group', () => {
  const {movieSelect} = pickerFor('');
  assert.ok(!movieSelect.children.some(node => node.tag === 'optgroup'));
  assert.deepEqual(movieSelect.options.slice(1).map(option => option.value), ['test/english', 'test/unlisted', 'test/indonesian']);
  const only = pickerFor('unknown').movieSelect;
  assert.deepEqual(only.options.slice(1).map(option => option.value), ['test/unlisted'], '"Language not listed" lists only those movies');
  assert.ok(!only.children.some(node => node.tag === 'optgroup'));
});

test('the picked movie\'s language line never claims the filtered language', () => {
  const info = {textContent: '', children: [], replaceChildren() { this.children = []; this.textContent = ''; }, append(...nodes) { this.children.push(...nodes); }};
  const document = {getElementById: () => ({hidden: false}), createTextNode: text => ({text}), createElement: () => ({})};
  const render = language => new Function('document', 'movieLanguageInfo', 'NO_LANGUAGE', 'movieLanguage', 'movieLanguageCodes', 'languageName', 'URL',
    `${functionSource('renderMovieLanguage')}\nreturn renderMovieLanguage;`)(document, info, 'Language not listed', {value: language}, utils.movieLanguageCodes, utils.languageName, URL);
  render('en')(unlisted);
  assert.equal(info.textContent, 'Language not listed · may not be in English');
  render('')(unlisted);
  assert.equal(info.textContent, 'Language not listed');
  render('unknown')(unlisted);
  assert.equal(info.textContent, 'Language not listed');
});

test('the results use the same rule as the picker, so a picked unlisted movie shows its cinemas', () => {
  const source = functionSource('renderComparison');
  assert.match(source, /const languageMatches = languageFilterKeeps\(movie, movieLanguage\.value\);/);
  assert.match(functionSource('updateMovieChoices'), /languageFilterKeeps\(movie, movieLanguage\.value\)/);
});

// The map side: Choose on map → back to Compare.
function chooser({origin = null, comparing = false} = {}) {
  const calls = [];
  const trigger = {focused: false, focus() { this.focused = true; calls.push('focus trigger'); }, scrollIntoView() {}};
  const choosePoint = {textContent: '', attrs: {}, setAttribute(name, value) { this.attrs[name] = value; }, click() { calls.push('choosePoint.click'); setChoosingRef(true); }};
  let setChoosingRef;
  const pointHint = {hidden: true, textContent: ''};
  const sortHint = {hidden: false, holdsFocus: false, contains() { return this.holdsFocus; }};
  const priceSort = {focus() { calls.push('focus sort'); }};
  const scope = {
    choosePoint, pointHint, map: null, renderMapLabel() {}, listing: {movies: [unlisted]}, movieSelect: {value: 'test/unlisted'},
    localStorage: {setItem() {}, removeItem() {}}, renderOrigin() { calls.push('renderOrigin'); sortHint.hidden = true; }, priceSort, comparing, ready: false, fit() {}, matched: () => [], cinemas: [],
    setView: view => calls.push(`setView ${view}`), switchView: view => calls.push(`switchView ${view}`),
    focusComparisonTitle: () => calls.push('focus title'), reduceMotion: true,
    document: {activeElement: null, getElementById: id => ({'sort-choose-point': trigger, 'sort-hint': sortHint})[id] || null},
  };
  const body = `let origin = ${JSON.stringify(origin)}, choosing = false, returnToCompare = false;
    ${functionSource('setChoosing')}\n${functionSource('returnFromChoosing')}\n${functionSource('setOrigin')}\n${functionSource('chooseFromCompare')}\n${functionSource('cancelChoosing')}
    return {setChoosing, setOrigin, chooseFromCompare, cancelChoosing, state: () => ({origin, choosing, returnToCompare})};`;
  const fns = new Function(...Object.keys(scope), body)(...Object.values(scope));
  setChoosingRef = fns.setChoosing;
  return {...fns, calls, pointHint, trigger, sortHint};
}

test('Choose on map from Compare: placing the point returns to the same comparison, sorted by distance', () => {
  const c = chooser();
  c.chooseFromCompare();
  assert.deepEqual(c.calls, ['switchView map', 'choosePoint.click']);
  assert.equal(c.state().choosing, true);
  assert.equal(c.pointHint.textContent, 'Tap your starting point on the map, then you go back to CLAUDE-TEST Language Not Listed.');
  c.calls.length = 0;
  c.setOrigin([115.17, -8.72]);
  assert.deepEqual(c.calls, ['renderOrigin', 'setView movies', 'focus title'], 'the results re-render with the point, then Compare comes back');
  assert.equal(c.state().returnToCompare, false, 'a later point set on the map itself stays on the map');
  c.calls.length = 0;
  c.setOrigin([115.2, -8.7]);
  assert.deepEqual(c.calls, ['renderOrigin'], 'no return when the person came from the map');
});

test('Use my location from the Nearest hint keeps keyboard focus on Sort once the hint closes', () => {
  const c = chooser({comparing: true});
  c.sortHint.holdsFocus = true; // focus is on the hint's "Use my location" button
  c.setOrigin([115.17, -8.72]);
  assert.deepEqual(c.calls, ['renderOrigin', 'focus sort']);
  const away = chooser({comparing: true});
  away.setOrigin([115.17, -8.72]);
  assert.deepEqual(away.calls, ['renderOrigin'], 'focus elsewhere is left alone');
});

test('Cancel or Escape after Choose on map returns to Compare without setting a point', () => {
  const c = chooser();
  c.chooseFromCompare();
  c.calls.length = 0;
  c.cancelChoosing();
  assert.deepEqual(c.calls, ['setView movies', 'focus trigger'], 'focus goes back to the button that left Compare');
  assert.equal(c.state().origin, null);
  assert.equal(c.state().choosing, false);
  c.calls.length = 0;
  c.cancelChoosing();
  assert.deepEqual(c.calls, [], 'Escape elsewhere changes nothing');
});

test('the Nearest hint, the map\'s Cancel button and Escape are wired to these steps', () => {
  assert.match(app, /getElementById\('sort-choose-point'\)\.addEventListener\('click', chooseFromCompare\);/);
  assert.match(app, /choosePoint\.addEventListener\('click',\(\)=>\{\s*if\(choosing\)\{cancelChoosing\(\);return;\}/);
  assert.match(app, /event\.key==='Escape'\)\{[^}]*cancelChoosing\(\);/);
  assert.match(functionSource('setView'), /if \(comparing\) \{ returnToCompare = false;/, 'switching to Compare by hand ends the round trip');
});

test('the README describes both', () => {
  assert.match(readme, /Language not listed yet/);
  assert.match(readme, /back to the same comparison/);
});
