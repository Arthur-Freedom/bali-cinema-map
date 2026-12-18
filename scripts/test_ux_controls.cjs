'use strict';
// Guards the Compare controls (UX review, 17 Dec 2026): a format or language filter must never
// drop the movie someone picked, Sort lives with the results it orders, and "Nearest to me"
// says why it needs a starting point instead of sitting greyed out.
// Runs the real updateMovieChoices and updateMovieUrl from app.js against a select that behaves
// like a browser's: assigning a value no option carries leaves it empty.
// PAGE_ROOT=<dir> runs the same checks against another copy of the site.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.PAGE_ROOT || path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('app.js'), html = read('index.html');
const {matchesMovieType, matchesMovieLanguage, languageFilterKeeps} = require(path.join(root, 'showtime-utils.js'));

// The source of one function declaration in app.js, braces balanced.
function functionSource(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `app.js should define ${name}`);
  let depth = 0;
  for (let i = app.indexOf('{', start); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  throw new Error(`unbalanced braces in ${name}`);
}

class FakeOption { constructor(text, value) { this.textContent = text; this.value = value; } }
// A <select> as browsers treat it: a value no option carries selects nothing.
function fakeSelect() {
  let options = [], value = '';
  return {
    disabled: false,
    get options() { return options; },
    replaceChildren(...children) { options = children; value = children[0]?.value ?? ''; },
    add(option) { options.push(option); },
    get value() { return value; },
    set value(next) { value = options.some(option => option.value === next) ? next : ''; },
  };
}

const showtimes = {
  date: '2026-12-17',
  movies: [
    {id: 'test/film-without-imax', title: 'CLAUDE-TEST Film Without IMAX', languageInfo: {status: 'verified', codes: ['id']}},
    {id: 'test/imax-film', title: 'CLAUDE-TEST IMAX Film', languageInfo: {status: 'verified', codes: ['en']}},
  ],
  screenings: [
    {movieId: 'test/film-without-imax', format: 'Regular 2D'},
    {movieId: 'test/imax-film', format: 'IMAX 2D'},
  ],
};

// The names each Seats & screen choice reads with inside a sentence, as app.js has them.
const EXPERIENCES = new Function(`return ${app.match(/const EXPERIENCES = (\{[\s\S]*?\});/)[1]}`)();
function controls() {
  const state = {experience: '', comparing: true};
  const movieSelect = fakeSelect(), movieLanguage = {value: ''}, priceSort = {value: 'price'};
  const movieDataStatus = {textContent: ''};
  const window = {location: {href: 'https://example.test/bali-cinema-map/'}, history: {replaceState(_, __, url) { window.location.href = String(url); }}};
  // Compare reads `listing` (today's snapshot unless the early listings are shown).
  const scope = {showtimes, listing: showtimes, compareDay: 'today', movieSelect, movieLanguage, priceSort, movieDataStatus, matchesMovieType, matchesMovieLanguage, languageFilterKeeps,
    NO_LANGUAGE: 'Language not listed', Option: FakeOption, window, movieExperience: () => state.experience, experienceName: () => EXPERIENCES[state.experience]};
  const body = `${functionSource('updateMovieChoices')}\n${functionSource('updateMovieUrl')}\nreturn {updateMovieChoices, updateMovieUrl};`;
  const fns = new Function(...Object.keys(scope), 'getComparing', body.replace(/\bcomparing\b/g, 'getComparing()'))(...Object.values(scope), () => state.comparing);
  const search = () => new URL(window.location.href).searchParams;
  return {state, movieSelect, movieLanguage, movieDataStatus, search, ...fns};
}

function pick(c, movieId) {
  c.updateMovieChoices();
  c.movieSelect.value = movieId;
  c.updateMovieChoices();
  c.updateMovieUrl();
}

test('a format that excludes the picked movie keeps the movie and its ?movie= link', () => {
  const c = controls();
  pick(c, 'test/film-without-imax');
  c.state.experience = 'imax';
  c.updateMovieChoices(); c.updateMovieUrl();
  assert.equal(c.movieSelect.value, 'test/film-without-imax', 'the picked movie stays selected');
  assert.equal(c.movieSelect.disabled, false, 'the movie picker stays usable');
  assert.equal(c.search().get('movie'), 'test/film-without-imax', 'the shared link keeps the movie');
  assert.equal(c.search().get('experience'), 'imax');
  const picked = c.movieSelect.options.find(option => option.value === 'test/film-without-imax');
  assert.match(picked.textContent, /not in these filters/, 'the picker says the movie is outside the filters');
  assert.match(c.movieDataStatus.textContent, /^1 movie in big-screen rooms\b/, 'the count still counts only movies that match, and names the chips\' choice');
});

test('going back to Any format shows the same movie again', () => {
  const c = controls();
  pick(c, 'test/film-without-imax');
  c.state.experience = 'imax'; c.updateMovieChoices();
  c.state.experience = ''; c.updateMovieChoices(); c.updateMovieUrl();
  assert.equal(c.movieSelect.value, 'test/film-without-imax');
  assert.equal(c.search().get('movie'), 'test/film-without-imax');
  assert.equal(c.movieSelect.options.find(option => option.value === 'test/film-without-imax').textContent, 'CLAUDE-TEST Film Without IMAX');
});

test('a spoken language that excludes the picked movie keeps the movie too', () => {
  const c = controls();
  pick(c, 'test/film-without-imax');
  c.movieLanguage.value = 'en';
  c.updateMovieChoices(); c.updateMovieUrl();
  assert.equal(c.movieSelect.value, 'test/film-without-imax');
  assert.equal(c.search().get('movie'), 'test/film-without-imax');
  assert.equal(c.search().get('language'), 'en');
});

test('without a picked movie, a filter still lists only the movies that match', () => {
  const c = controls();
  c.state.experience = 'imax'; c.updateMovieChoices();
  assert.deepEqual(c.movieSelect.options.slice(1).map(option => option.value), ['test/imax-film']);
  assert.equal(c.movieSelect.value, '');
});

test('the results say which filter hides the movie and offer a one-tap reset', () => {
  assert.match(html, /<button id="comparison-reset" type="button"[^>]*>/, 'index.html has the reset button in the empty results message');
  assert.match(app, /comparisonReset\.addEventListener\('click'/, 'app.js resets the filter that hides the movie');
  assert.match(app, /Show any language/);
  assert.match(app, /Show any seats or screen/, 'the reset says the filter\'s own words');
});

test('Sort sits in the results header, not in the filter stack', () => {
  const finder = html.slice(html.indexOf('<section id="movie-finder"'), html.indexOf('</section>', html.indexOf('<section id="movie-finder"')));
  const heading = html.slice(html.indexOf('<header class="comparison-heading">'), html.indexOf('</header>', html.indexOf('<header class="comparison-heading">')));
  assert.ok(finder.length > 0 && heading.length > 0, 'index.html still has the movie finder and the results header');
  assert.doesNotMatch(finder, /id="price-sort"/, 'Sort is not one of the filters');
  assert.match(heading, /id="price-sort"/, 'Sort is next to the results heading and count');
});

test('Nearest to me stays pickable and says it needs a starting point', () => {
  assert.doesNotMatch(app, /option\[value="distance"\]'\)\.disabled\s*=/, 'the Nearest option is never greyed out without a reason');
  assert.match(html, /<option value="distance">Nearest to me<\/option>/, 'the hint under Sort says why, so the option keeps its plain name');
  assert.match(html, /id="sort-hint"[^>]*>[\s\S]*?id="sort-use-location"[\s\S]*?id="sort-choose-point"/, 'the hint offers both ways to set a starting point');
});

// The source of the callback in `${target}.addEventListener('${event}', …)`, braces balanced.
function listenerSource(target, event) {
  const call = `${target}.addEventListener('${event}',`;
  const at = app.indexOf(call);
  assert.ok(at >= 0, `app.js should listen for ${event} on ${target}`);
  const start = at + call.length;
  let depth = 0;
  for (let i = app.indexOf('{', start); i < app.length; i++) {
    if (app[i] === '{') depth++;
    if (app[i] === '}' && --depth === 0) return app.slice(start, i + 1).trim();
  }
  throw new Error(`unbalanced braces in the ${event} listener`);
}

test('Show all seats & screens moves keyboard focus to the film title instead of dropping it', () => {
  // The pressed button hides once the results return; without this, focus falls back to <body>.
  const focusCalls = [];
  const title = {tabIndex: 0, focus(options) { focusCalls.push(options); }, scrollIntoView() {}};
  const document = {getElementById: id => (id === 'comparison-title' ? title : null)};
  const steps = [];
  const scope = {comparisonReset: {dataset: {filter: 'format'}}, document, reduceMotion: true, movieLanguage: {value: 'en'},
    setMovieExperience: value => steps.push(`format=${value}`), updateMovieChoices: () => steps.push('choices'),
    renderComparison: () => steps.push('render'), updateMovieUrl: () => steps.push('url')};
  const helper = app.includes('function focusComparisonTitle(') ? functionSource('focusComparisonTitle') : '';
  const onReset = new Function(...Object.keys(scope), `${helper}\nreturn ${listenerSource('comparisonReset', 'click')};`)(...Object.values(scope));
  onReset();
  assert.deepEqual(steps, ['format=', 'choices', 'render', 'url'], 'the format filter is cleared and the results redrawn');
  assert.equal(title.tabIndex, -1, 'the title can hold focus');
  assert.deepEqual(focusCalls, [{preventScroll: true}], 'focus moves to the film title');
});
