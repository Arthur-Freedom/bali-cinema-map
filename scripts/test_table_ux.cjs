'use strict';
// "should we be able to sort, filter that table too? ... filter on Format similar to Seats & screen so it's
// consistent and linked?" (owner, 18 Dec 2026). One vocabulary for rooms everywhere, one state for each control:
// the chips above the results ARE the Seats & screen select, and the column headers ARE the Sort select.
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
// A small DOM stand-in: elements keep their text, children, attributes and disabled state, as the page reads them.
function fakeElement(tag) {
  const attributes = {};
  return {
    tag, children: [], dataset: {}, className: '', disabled: false, hidden: false, title: '', _text: '',
    get textContent() { return this._text + this.children.map(child => typeof child === 'string' ? child : child.textContent).join(''); },
    set textContent(value) { this._text = String(value); this.children = []; },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; this._text = ''; },
    setAttribute(name, value) { attributes[name] = String(value); },
    getAttribute(name) { return attributes[name] ?? null; },
    removeAttribute(name) { delete attributes[name]; },
    contains() { return false; },
    querySelector() { return null; },
  };
}
const fakeDocument = {createElement: fakeElement, activeElement: null};

// Every format string published in the 143 saved versions of showtimes.json up to 18 Dec 2026 (15 strings),
// plus whatever today's files list.
const HISTORY = ['VIP 2D', 'Regular 2D', 'Deluxe', 'Executive', 'Reguler 2D', 'Premiere 2D', 'IMAX 2D', 'Regular 3D', 'Premiere',
  'Regular - (Magnify8) 2D', 'Regular 2D,3D,Atmos', 'IMAX 3D Film', 'Special Film', 'Regular 2D,Atmos,', 'Regular 2D,Atmos'];
const savedFormats = () => {
  const formats = new Set(HISTORY);
  for (const file of ['showtimes.json', 'showtimes-next.json']) {
    try { JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')).screenings.forEach(s => formats.add(s.format)); } catch {}
  }
  return [...formats];
};

test('"Regular seats" includes XXI\'s regular rooms, which the source spells "Reguler"', () => {
  // 13 of today's 21 Avengers: Doomsday listings at 7 XXI cinemas were missing from "Regular seats".
  assert.equal(utils.matchesMovieType('Reguler 2D', 'regular'), true);
  assert.equal(utils.matchesMovieType('Reguler 2D', 'big-seats'), false);
});

test('every room ever listed gets exactly one plain kind; a room the site cannot name is "Other rooms", never lost', () => {
  const kinds = Object.keys(utils.SEAT_KINDS);
  assert.deepEqual(Object.values(utils.SEAT_KINDS), ['Big seats', 'Big screen', 'Regular seats', 'Other rooms']);
  for (const format of savedFormats()) {
    const matching = kinds.filter(kind => utils.matchesMovieType(format, kind));
    assert.equal(matching.length, 1, `${format} → ${matching.join(', ') || 'no kind'}`);
    assert.equal(matching[0], utils.roomKind(format).kind, `${format}: the filter and the row label agree`);
  }
  assert.equal(utils.roomKind('Special Film').kind, 'other');
  assert.equal(utils.roomKind('IMAX 3D Film').kind, 'imax');
  assert.equal(utils.roomKind('Executive').kind, 'big-seats');
});

test('Magnify8 is named for what it is: Cinépolis regular seats that vibrate', () => {
  assert.deepEqual(utils.roomKind('Regular - (Magnify8) 2D'), {kind: 'regular', room: 'magnify8', name: 'Magnify8 2D', note: 'seats vibrate', threeD: false});
  assert.equal(utils.roomKind('Reguler 2D').name, 'Regular 2D', 'the room name is spelled in English');
  assert.equal(utils.roomKind('Regular 3D').threeD, true);
});

test('the table speaks the filter\'s words: column "Seats & screen", each row the kind first, then the room', () => {
  assert.match(html, /<th scope="col">Seats &amp; screen<\/th>/);
  assert.doesNotMatch(html, /<th scope="col">Format<\/th>/);
  const seatCell = new Function('document', 'roomKind', 'SEAT_KINDS', `${functionSource('seatCell')}\nreturn seatCell;`)(fakeDocument, utils.roomKind, utils.SEAT_KINDS);
  const cell = seatCell({format: 'Premiere 2D'});
  assert.equal(cell.dataset.label, 'Seats & screen', 'phones label the cell with the column name');
  assert.deepEqual(cell.children.map(child => child.textContent), ['Big seats', 'Premiere 2D']);
  assert.deepEqual(seatCell({format: 'Reguler 2D'}).children.map(child => child.textContent), ['Regular seats', 'Regular 2D']);
  // Newcomers read "Deluxe" at Rp25.000 as cheap luxury; it is Cineplex's standard room.
  assert.deepEqual(seatCell({format: 'Deluxe'}).children.map(child => child.textContent), ['Regular seats', 'Deluxe']);
  assert.deepEqual(seatCell({format: 'Regular 3D'}).children.map(child => child.textContent), ['Regular seats · 3D', 'Regular 3D']);
  assert.deepEqual(seatCell({format: 'Special Film'}).children.map(child => child.textContent), ['Other room', 'Special Film']);
});

// renderSeatChips, run as the page runs it: counts per kind, the pressed chips follow the one Seats & screen state.
function chipsFor(offers, by, value) {
  const kindList = fakeElement('span'), roomList = fakeElement('span'), roomLabel = fakeElement('span'), group = fakeElement('div');
  roomLabel.textContent = 'Big seats by chain';
  const experiences = new Function(`return ${app.match(/const EXPERIENCES = (\{[\s\S]*?\});/)[1]}`)();
  const scope = {document: fakeDocument, countSeatKinds: utils.countSeatKinds, SEAT_KINDS: utils.SEAT_KINDS, SEAT_ROOMS: utils.SEAT_ROOMS,
    matchesMovieType: utils.matchesMovieType, EXPERIENCES: experiences, movieExperience: () => value,
    seatChips: group, seatChipList: kindList, seatRoomList: roomList, seatRoomLabel: roomLabel,
    movieCount: n => `${n} ${n === 1 ? 'movie' : 'movies'}`, cinemaCount: n => `${n} ${n === 1 ? 'cinema' : 'cinemas'}`};
  new Function(...Object.keys(scope), `${functionSource('renderSeatChips')}\nreturn renderSeatChips;`)(...Object.values(scope))(offers, by);
  const read = chip => ({value: chip.dataset.value, text: chip.textContent, pressed: chip.getAttribute('aria-pressed'), disabled: chip.disabled, name: chip.getAttribute('aria-label')});
  return {hidden: group.hidden, kinds: kindList.children.map(read), roomsHidden: roomList.hidden, rooms: roomList.children.filter(c => c !== roomLabel).map(read)};
}
const offer = (cinemaId, format, movieId = 'claude-test/movie') => ({cinemaId, movieId, format});
const doomsday = [offer('claude-test-a', 'Premiere 2D'), offer('claude-test-a', 'Reguler 2D'), offer('claude-test-b', 'Executive'),
  offer('claude-test-b', 'Deluxe'), offer('claude-test-c', 'Regular 2D'), offer('claude-test-c', 'Regular 3D')];

test('chips above the results: Any, Big seats, Big screen, Regular seats, each with how many cinemas list it', () => {
  const {hidden, kinds, roomsHidden} = chipsFor(doomsday, 'cinemaId', '');
  assert.equal(hidden, false);
  assert.deepEqual(kinds.map(c => [c.value, c.text, c.pressed, c.disabled]), [
    ['', 'Any3', 'true', false], ['big-seats', 'Big seats2', 'false', false], ['imax', 'Big screen0', 'false', true], ['regular', 'Regular seats3', 'false', false]],
    'a kind no cinema lists is greyed out, not hidden');
  assert.equal(kinds[1].name, 'Big seats, 2 cinemas', 'the count is named for screen readers');
  assert.equal(roomsHidden, true, 'chain rooms wait until Big seats is picked');
});

test('once Big seats is picked, each chain\'s big-seat room is a second row; picking one keeps Big seats lit', () => {
  const big = chipsFor(doomsday, 'cinemaId', 'big-seats');
  assert.equal(big.roomsHidden, false);
  assert.deepEqual(big.rooms.map(c => [c.value, c.text, c.pressed, c.disabled]), [
    ['premiere', 'XXI Premiere1', 'false', false], ['vip', 'Cinépolis VIP0', 'false', true], ['executive', 'Denpasar Cineplex Executive1', 'false', false]]);
  const premiere = chipsFor(doomsday, 'cinemaId', 'premiere');
  assert.deepEqual([...premiere.kinds, ...premiere.rooms].filter(c => c.pressed === 'true').map(c => c.value), ['big-seats', 'premiere']);
  assert.equal(chipsFor(doomsday, 'cinemaId', 'regular').roomsHidden, true);
  const special = chipsFor([...doomsday, offer('claude-test-d', 'Special Film')], 'cinemaId', '').kinds;
  assert.deepEqual(special.find(c => c.value === 'other'), {value: 'other', text: 'Other rooms1', pressed: 'false', disabled: false, name: 'Other rooms, 1 cinema'});
  assert.equal(chipsFor(doomsday, 'cinemaId', '').kinds.some(c => c.value === 'other'), false, 'Other rooms appears only when listed');
});

test('before a movie is picked, the chips count movies, so "which movies have big seats?" is one tap', () => {
  // Three cinemas, two movies: the counts must be movies, not the cinemas that list them.
  const screenings = [offer('claude-test-a', 'Premiere 2D', 'claude-test/big'), offer('claude-test-b', 'Executive', 'claude-test/big'),
    offer('claude-test-c', 'Reguler 2D', 'claude-test/big'), offer('claude-test-a', 'Reguler 2D', 'claude-test/plain'), offer('claude-test-c', 'Regular 2D', 'claude-test/plain')];
  assert.deepEqual(chipsFor(screenings, 'movieId', '').kinds.map(c => c.name), ['Any, 2 movies', 'Big seats, 1 movie', 'Big screen, 0 movies', 'Regular seats, 2 movies']);
  assert.deepEqual(utils.countSeatKinds(screenings), {all: 3, 'big-seats': 2, regular: 2}, 'and per movie, the cinemas');
});

// The one Seats & screen state, run as the page runs it: setMovieExperience is its only writer.
function seatState(start = '') {
  const movieType = {value: '', querySelector: () => ({append() {}})};
  const calls = [];
  const scope = {movieType, Option: function Option(text, value) { return {text, value, parentElement: null, remove() {}}; },
    updateMovieChoices: () => calls.push('choices'), renderComparison: () => calls.push('render'), updateMovieUrl: () => calls.push('url'),
    keepResultsInView: () => calls.push('in view'), SEAT_ROOMS: utils.SEAT_ROOMS};
  const handler = app.slice(app.indexOf("seatChips.addEventListener('click', event => {") + "seatChips.addEventListener('click', ".length, app.indexOf('\n  });', app.indexOf("seatChips.addEventListener('click'")) + 4);
  const body = `const EXPERIENCES = ${app.match(/const EXPERIENCES = (\{[\s\S]*?\});/)[1]}; let experience = '';
    const movieExperience = () => experience;
    ${functionSource('setMovieExperience')}
    const otherOption = new Option('Other rooms', 'other');
    ${functionSource('syncOtherOption')}
    ${functionSource('chooseExperience')}
    setMovieExperience(${JSON.stringify(start)});
    return {setMovieExperience, chooseExperience, movieExperience, click: ${handler.trim().replace(/;$/, '')}};`;
  const state = new Function(...Object.keys(scope), body)(...Object.values(scope));
  const click = (value, tier = 'kind') => { const chip = {dataset: {value, tier}}; chip.closest = () => chip; state.click({target: chip}); return [state.movieExperience(), movieType.value]; };
  return {...state, movieType, calls, click};
}

test('chips and the sidebar select are one state: either one sets it, both show it, the link follows', () => {
  const state = seatState();
  state.chooseExperience('premiere');
  assert.deepEqual([state.movieExperience(), state.movieType.value], ['premiere', 'premiere'], 'the select shows the chips\' choice');
  assert.deepEqual(state.calls, ['choices', 'render', 'url'], 'movie list, results and link all follow');
  state.setMovieExperience('premium');
  assert.deepEqual([state.movieExperience(), state.movieType.value], ['big-seats', 'big-seats'], 'older "premium" links open Big seats');
  state.setMovieExperience('not-a-room');
  assert.deepEqual([state.movieExperience(), state.movieType.value], ['', ''], 'an unknown link value falls back to Any');
  assert.match(app, /movieType\.addEventListener\('change', \(\) => chooseExperience\(movieType\.value\)\);/, 'the select goes through the same path');
  assert.match(functionSource('updateMovieUrl'), /url\.searchParams\.set\('experience', movieExperience\(\)\)/);
  assert.match(functionSource('renderComparison'), /renderSeatChips\(/, 'every render redraws the chips from the state');
  assert.match(html, /<span id="seat-chips-label" class="seat-chips-label">Seats &amp; screen<\/span>/, 'the chips carry the select\'s name');
});

test('chip presses: a kind picks it; the chosen chain room pressed again goes back to all big seats', () => {
  const first = seatState('');
  assert.deepEqual(first.click('big-seats'), ['big-seats', 'big-seats']);
  assert.deepEqual(first.calls, ['choices', 'render', 'url', 'in view'], 'a chip press keeps the chips and first results on screen');
  assert.deepEqual(seatState('big-seats').click('premiere', 'room'), ['premiere', 'premiere']);
  assert.deepEqual(seatState('premiere').click('premiere', 'room'), ['big-seats', 'big-seats']);
  assert.deepEqual(seatState('premiere').click('big-seats'), ['big-seats', 'big-seats'], 'Big seats widens a chain room back');
  const same = seatState('regular');
  assert.deepEqual(same.click('regular'), ['regular', 'regular']);
  assert.deepEqual(same.calls, [], 'pressing the chosen kind again changes nothing');
});

test('column headers sort the table with the Sort select\'s state; the sorted column says so', () => {
  const sortOptions = [...html.matchAll(/<option value="(\w+)">/g)].map(m => m[1]);
  const heads = [...html.matchAll(/<button type="button" class="sort-head" data-sort="(\w+)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]);
  assert.deepEqual(heads, [['name', 'Cinema'], ['price', 'Ticket price'], ['time', 'Showtimes · WITA']]);
  for (const [sort] of heads) assert.ok(sortOptions.includes(sort), `${sort} is a Sort option`);
  const cells = heads.map(() => fakeElement('th'));
  const buttons = heads.map(([sort], i) => Object.assign(fakeElement('button'), {dataset: {sort}, parentElement: cells[i]}));
  const priceSort = {value: 'price'};
  new Function('sortHeads', 'priceSort', 'SORT_NAMES', `${functionSource('renderSortHeads')}\nreturn renderSortHeads;`)(buttons, priceSort,
    {name: 'cinema name, A to Z', price: 'lowest price first', time: 'soonest showtime first'})();
  assert.deepEqual(cells.map(cell => cell.getAttribute('aria-sort')), [null, 'ascending', null]);
  assert.equal(buttons[2].title, 'Sort: soonest showtime first');
  const click = app.slice(app.indexOf("sortHeads.forEach(head => head.addEventListener('click'"), app.indexOf('}));', app.indexOf("sortHeads.forEach(head")));
  assert.match(click, /priceSort\.value = head\.dataset\.sort;\s*priceSort\.dispatchEvent\(new Event\('change'\)\);/, 'a header click is a Sort change');
  assert.match(functionSource('renderSortChoice'), /renderSortHeads\(\);/);
});

test('Executive is described from evidence: big leather armchairs, nothing unverified', () => {
  // The cinema's photo shows individual leather armchairs with cupholders; "sofas" read as couches.
  const select = html.slice(html.indexOf('<select id="movie-type"'), html.indexOf('</select>', html.indexOf('<select id="movie-type"')));
  assert.match(select, />Big seats · recliners &amp; armchairs</);
  assert.match(select, />Denpasar Cineplex Executive · armchairs</, 'the chain is named as the rows name the cinema');
  assert.doesNotMatch(html, /sofa|not recliners|no served food/i);
});

test('chips and header buttons are full-size controls', () => {
  const rule = selector => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf('}', at)); };
  assert.match(rule('.seat-chip'), /min-height: var\(--control-h\);/);
  assert.match(rule('.sort-head'), /min-height: var\(--control-h\);/);
});

test('"What do these mean?" beside the chips opens Settings on the room guide, unfolded and focused', () => {
  const chipsHtml = html.slice(html.indexOf('<div id="seat-chips"'), html.indexOf('</div>', html.indexOf('<div id="seat-chips"')));
  assert.match(chipsHtml, /<button id="room-guide-open" class="room-guide-open" type="button" aria-controls="settings-menu">What do these mean\?<\/button>/);
  assert.match(html, /<details id="room-guide" class="format-guide">\s*<summary>Big seats, big screen or regular\?<\/summary>/);
  const opened = [], focused = [], scrolled = [];
  const summary = {focus: options => focused.push(options)};
  const menu = {matches: () => false, showPopover: options => opened.push(options)};
  const guide = {open: false, querySelector: () => summary, scrollIntoView: options => scrolled.push(options)};
  const document = {getElementById: id => ({'settings-menu': menu, 'room-guide': guide})[id]};
  const source = {id: 'room-guide-open'};
  new Function('document', 'reduceMotion', `${functionSource('openRoomGuide')}\nreturn openRoomGuide;`)(document, true)(source);
  assert.deepEqual(opened, [{source}], 'Settings opens, and focus can return to the button');
  assert.equal(guide.open, true);
  assert.equal(focused.length, 1);
  assert.deepEqual(scrolled, [{block: 'start', behavior: 'instant'}]);
  menu.matches = () => true;
  new Function('document', 'reduceMotion', `${functionSource('openRoomGuide')}\nreturn openRoomGuide;`)(document, true)(source);
  assert.equal(opened.length, 1, 'an open Settings is not reopened (that would throw)');
});

test('after a chip or Sort change, the chips and the first results stay on screen; the page never jumps to the top', () => {
  const run = (toolsTop, firstTop) => {
    const scrolled = [];
    const scope = {comparisonTable: {hidden: false}, comparisonRows: {firstElementChild: {getBoundingClientRect: () => ({top: firstTop})}},
      filmOverview: {hidden: true}, comparisonTools: {getBoundingClientRect: () => ({top: toolsTop}), scrollIntoView: options => scrolled.push(options)},
      window: {innerHeight: 844}, reduceMotion: true, RESULT_PEEK: 96};
    new Function(...Object.keys(scope), `${functionSource('keepResultsInView')}\nreturn keepResultsInView;`)(...Object.values(scope))();
    return scrolled;
  };
  assert.deepEqual(run(300, 500), [], 'already in view: nothing moves');
  assert.deepEqual(run(700, 882), [{block: 'start', behavior: 'instant'}], 'the first result fell below the phone screen (the newcomer\'s 882 px)');
  assert.deepEqual(run(-325, 40), [{block: 'start', behavior: 'instant'}], 'the chips scrolled off the top');
  const sortHandler = app.slice(app.indexOf("priceSort.addEventListener('change'"), app.indexOf('});', app.indexOf("priceSort.addEventListener('change'")));
  assert.match(sortHandler, /renderComparison\(\); updateMovieUrl\(\);\s*keepResultsInView\(\);/, 'Sort (and the column headers, which change it) too');
  assert.match(css, /scroll-margin-top: 76px;/, 'phones stop it under the sticky view switch');
});

test('row labels and showtimes do not look like buttons: no borders; the next showtime stays highlighted', () => {
  const rule = selector => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf('}', at)); };
  assert.doesNotMatch(rule('.room-kind'), /border:/);
  assert.doesNotMatch(rule('.showtimes span'), /border:|background:/);
  assert.match(rule('.showtimes .next-showtime'), /background: var\(--brand-soft\);/);
});

test('the toolbar never widens a 320px phone: the Sort select\'s natural width cannot stretch the heading grid', () => {
  // A grid item's automatic minimum is its min-content width; the Sort select's is 310px, which pushed the
  // whole heading 50px past a 320px screen until the toolbar was allowed to shrink.
  const at = css.indexOf('\n.comparison-tools {');
  assert.ok(at >= 0);
  assert.match(css.slice(at, css.indexOf('}', at)), /min-width: 0;/);
});
