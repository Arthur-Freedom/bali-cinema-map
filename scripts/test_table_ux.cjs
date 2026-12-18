'use strict';
// "should we be able to sort, filter that table too? ... filter on Format similar to Seats & screen so it's
// consistent and linked?" (owner, 18 Dec 2026). One vocabulary for rooms everywhere, one control for each choice.
// Island (18 Dec 2026): rows replace the comparison table at every width; the chips are still the only Seats & screen
// control and the Soonest / Cheapest / Nearest switch is the only sort.
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./island_kit.cjs');

const utils = K.U;
const html = K.read('index.html');
const css = K.read('style.css');
const app = K.read('app.js');
const rule = selector => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, selector); return css.slice(at, css.indexOf('}', at)); };
const today = K.json('showtimes.json');
const DUNE = '2026/dune-messiah';

// Every format string published in the 143 saved versions of showtimes.json up to 18 Dec 2026 (15 strings),
// plus whatever today's files list.
const HISTORY = ['VIP 2D', 'Regular 2D', 'Deluxe', 'Executive', 'Reguler 2D', 'Premiere 2D', 'IMAX 2D', 'Regular 3D', 'Premiere',
  'Regular - (Magnify8) 2D', 'Regular 2D,3D,Atmos', 'IMAX 3D Film', 'Special Film', 'Regular 2D,Atmos,', 'Regular 2D,Atmos'];
const savedFormats = () => {
  const formats = new Set(HISTORY);
  for (const file of ['showtimes.json', 'showtimes-next.json']) K.json(file).screenings.forEach(s => formats.add(s.format));
  return [...formats];
};
// Today's listings with Dune's screenings replaced by invented ones (CLAUDE-TEST prices end in 1, so no real row matches).
const screening = (cinemaId, format, price = 50001, movieId = DUNE) => ({movieId, cinemaId, format, price, times:['20:00', '22:00']});
function invented(screenings, {others = true} = {}) {
  const kept = others ? today.screenings.filter(s => s.movieId !== DUNE) : [];
  return K.realData({today:{...today, screenings:[...kept, ...screenings]}});
}
// "Doomsday" as it was listed on 18 Dec: three cinemas, big seats at two of them.
const DOOMSDAY = [screening('level-21-xxi', 'Premiere 2D', 100001), screening('level-21-xxi', 'Reguler 2D', 45001), screening('denpasar-cineplex', 'Executive', 30001),
  screening('denpasar-cineplex', 'Deluxe', 25001), screening('cinemaxx-lippo-mall-kuta', 'Regular 2D', 40001), screening('cinemaxx-lippo-mall-kuta', 'Regular 3D', 55001)];
const moviePage = (query = '', screenings = DOOMSDAY) => K.page(`?movie=${DUNE}${query}&at=19:00`, {data:invented(screenings)});
const seatGroup = view => K.find(view, node => node.props['aria-labelledby'] === 'seats-label');
const chainGroup = view => K.find(view, node => node.props['aria-label'] === 'Big seats by chain');
const read = chip => ({value:chip.props['data-key'].slice('seat:'.length), text:K.squash(chip).replace(/\s+(\d+)$/, '$1'), pressed:chip.props['aria-pressed'],
  disabled:Boolean(chip.props.disabled), name:chip.props['aria-label']});
const kindChips = view => K.findAll(seatGroup(view), node => K.hasClass(node, 'chip-kind')).map(read);
const roomChips = view => (chainGroup(view) ? K.findAll(chainGroup(view), node => K.hasClass(node, 'chip-room')).map(read) : null);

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

test('rows speak the filter\'s words: each room line is the kind first, then the cinema\'s own room name', () => {
  const formats = ['Premiere 2D', 'Reguler 2D', 'Deluxe', 'Regular 3D', 'Special Film'];
  const p = moviePage('', formats.map((format, i) => screening('level-21-xxi', format, 30001 + i * 10000)));
  const lines = K.byClass(p.view(), 'room-line').map(line => [K.squash(K.byClass(line, 'kind')[0]), K.squash(K.byClass(line, 'rn')[0])]);
  assert.deepEqual(lines, [['Big seats', 'Premiere 2D'], ['Regular seats', 'Regular 2D'], ['Regular seats', 'Deluxe'], ['Regular seats · 3D', 'Regular 3D'], ['Other room', 'Special Film']],
  // Newcomers read "Deluxe" at Rp25.000 as cheap luxury; it is Cineplex's standard room.
  'rooms cheapest first (the invented prices rise in this order), each named by its kind');
  assert.doesNotMatch(K.squash(p.view()), /\bFormat\b/, 'no "Format" column word left');
  assert.equal(K.findAll(p.view(), node => node.tag === 'table').length, 0, 'rows, not a table, at every width');
});

test('chips above the rows: Any, Big seats, Big screen, Regular seats, each with how many cinemas list it', () => {
  const view = moviePage().view();
  assert.deepEqual(kindChips(view).map(c => [c.value, c.text, c.pressed, c.disabled]), [
    ['', 'Any3', 'true', false], ['big-seats', 'Big seats2', 'false', false], ['imax', 'Big screen · IMAX0', 'false', true], ['regular', 'Regular seats3', 'false', false]],
  'a kind no cinema lists is greyed out, not hidden');
  assert.equal(kindChips(view)[1].name, 'Big seats, 2 cinemas', 'the count is named for screen readers');
  assert.equal(roomChips(view), null, 'chain rooms wait until Big seats is picked');
});

test('once Big seats is picked, each chain\'s big-seat room is a second row; picking one keeps Big seats lit', () => {
  const big = moviePage('&experience=big-seats').view();
  assert.deepEqual(roomChips(big).map(c => [c.value, c.text, c.pressed, c.disabled]), [
    ['premiere', 'XXI Premiere1', 'false', false], ['vip', 'Cinépolis VIP0', 'false', true], ['executive', 'Denpasar Cineplex Executive1', 'false', false]]);
  const premiere = moviePage('&experience=premiere').view();
  assert.deepEqual([...kindChips(premiere), ...roomChips(premiere)].filter(c => c.pressed === 'true').map(c => c.value), ['big-seats', 'premiere']);
  assert.equal(roomChips(moviePage('&experience=regular').view()), null);
  const special = kindChips(moviePage('', [...DOOMSDAY, screening('galeria-xxi', 'Special Film')]).view());
  assert.deepEqual(special.find(c => c.value === 'other'), {value:'other', text:'Other rooms1', pressed:'false', disabled:false, name:'Other rooms, 1 cinema'});
  assert.equal(kindChips(moviePage().view()).some(c => c.value === 'other'), false, 'Other rooms appears only when listed');
});

test('on a narrow phone the chain chips name only the chain, so the row fits; the spoken name stays whole', () => {
  const chips = K.findAll(chainGroup(moviePage('&experience=big-seats').view()), node => K.hasClass(node, 'chip-room'));
  const narrow = chip => K.squash({...chip, children:chip.children.filter(part => !K.hasClass(part, 'chip-room-name'))});
  assert.deepEqual(chips.map(narrow), ['XXI1', 'Cinépolis0', 'Denpasar Cineplex1'], 'under the row label "By chain"');
  assert.deepEqual(chips.map(chip => chip.props['aria-label']), ['XXI Premiere, 1 cinema', 'Cinépolis VIP, 0 cinemas', 'Denpasar Cineplex Executive, 1 cinema']);
  assert.match(css, /@media \(max-width: 559px\) \{\s*\.chip-room-name,\s*\.chain-row \.control-label \{\s*display: none;/,
    'phones show the chain only, and the row label gives way, so XXI · Cinépolis · Denpasar Cineplex fit one line');
});

test('the chips never strand a choice: shown while one is set, and Any is always pressable', () => {
  // A language with no listings must not hide the way back.
  const none = K.page(`?movie=${DUNE}&experience=imax&language=id`);
  assert.deepEqual(kindChips(none.view()).filter(c => !c.disabled).map(c => c.value), ['', 'imax'], 'Any and the chosen kind');
  none.press('seat:');
  assert.equal(none.state.experience, '');
  assert.equal(seatGroup(K.page(`?movie=${DUNE}&language=id`).view()), null, 'nothing listed and nothing chosen: no chips');
});

test('before a movie is picked, the chips count movies, so "which movies have big seats?" is one tap', () => {
  // Three cinemas, two movies: the counts must be movies, not the cinemas that list them.
  const big = '2026/avengers-doomsday', plain = '2026/pok-ame-ame';
  const data = K.realData({today:{...today, movies:today.movies.filter(movie => movie.id === big || movie.id === plain),
    screenings:[screening('level-21-xxi', 'Premiere 2D', 50001, big), screening('denpasar-cineplex', 'Executive', 30001, big),
      screening('tsm-xxi', 'Reguler 2D', 40001, big), screening('level-21-xxi', 'Reguler 2D', 40001, plain), screening('tsm-xxi', 'Regular 2D', 40001, plain)]}});
  const home = K.page('?at=19:00', {data});
  assert.deepEqual(kindChips(home.view()).map(c => c.name), ['Any, 2 movies', 'Big seats, 1 movie', 'Big screen · IMAX, 0 movies', 'Regular seats, 2 movies']);
  home.press('seat:big-seats');
  assert.deepEqual(K.findAll(K.find(home.view(), node => node.tag === 'ul' && K.hasClass(node, 'rail')), node => K.hasClass(node, 'card-title')).map(K.squash),
    ['Avengers: Doomsday'], 'one tap lists the movies with big seats');
});

test('the chips are the only Seats & screen control: no select, at any width or state', () => {
  assert.doesNotMatch(html, /id="movie-type"|for="movie-type"|id="movie-select"/, 'no seats select and no movie select');
  for (const query of ['', `?movie=${DUNE}`, `?movie=${DUNE}&experience=big-seats`]) {
    const view = K.page(query).view();
    assert.equal(K.findAll(view, node => K.squash(node) === 'Seats & screen' && node.tag !== 'div').length, 1, query || 'home');
    assert.deepEqual(K.findAll(view, node => node.tag === 'select').map(node => node.props['data-key']), ['language'], 'the only select is the spoken language');
  }
});

test('a chip sets the one state; the rows, the movie rail and the link follow', () => {
  const p = moviePage();
  p.press('seat:big-seats');
  assert.equal(p.state.experience, 'big-seats');
  assert.equal(new URL(p.location.href).searchParams.get('experience'), 'big-seats', 'the link keeps it');
  assert.deepEqual(K.rows(p.view()).map(K.rowName), ['Denpasar Cineplex', 'Level 21 XXI']);
  assert.ok(K.byClass(p.view(), 'kind').every(kind => K.squash(kind) === 'Big seats'), 'only big-seat rooms are listed');
  assert.equal(K.page('?experience=not-a-room').state.experience, '', 'an unknown link value falls back to Any');
});

test('the movie list and the rows say what narrowed them: "in big seats"', () => {
  const home = K.page('?experience=big-seats&at=12:00');
  assert.match(K.squash(K.byClass(home.view(), 'sub')[0]), /^\d+ movies? at \d+ of 12 cinemas · big seats\./);
  const p = moviePage('&experience=big-seats');
  assert.equal(K.squash(K.byClass(p.view(), 'order')[0]), '2 cinemas · soonest first · big seats');
  const early = K.page('?day=tomorrow&experience=premiere');
  assert.match(K.squash(K.byClass(early.view(), 'sub')[0]), /· XXI Premiere\./);
});

test('chip presses: a kind picks it; the chosen chain room pressed again goes back to all big seats', () => {
  const first = moviePage();
  first.press('seat:big-seats');
  assert.equal(first.state.experience, 'big-seats');
  assert.deepEqual(first.effects.at(-1), ['settled'], 'a chip press keeps the chips and first results on screen');
  const room = moviePage('&experience=big-seats');
  room.press('seat:premiere');
  assert.equal(room.state.experience, 'premiere');
  room.press('seat:premiere');
  assert.equal(room.state.experience, 'big-seats', 'the chosen chain room pressed again widens to all big seats');
  const widen = moviePage('&experience=premiere');
  widen.press('seat:big-seats');
  assert.equal(widen.state.experience, 'big-seats', 'Big seats widens a chain room back');
  const same = moviePage('&experience=regular');
  const before = same.location.href;
  same.press('seat:regular');
  assert.equal(same.location.href, before);
  assert.deepEqual(same.effects, [], 'pressing the chosen kind again changes nothing');
});

test('Soonest, Cheapest and Nearest are one switch: the pressed one is the order the rows say they follow', () => {
  const p = moviePage();
  const sorts = () => K.findAll(K.find(p.view(), node => node.props['aria-label'] === 'Sort cinemas'), node => node.tag === 'button');
  assert.deepEqual(sorts().map(button => [K.squash(button), button.props['aria-pressed']]), [['Soonest', 'true'], ['Cheapest', 'false'], ['Nearest', 'false']]);
  p.press('sort:price');
  assert.deepEqual(sorts().map(button => button.props['aria-pressed']), ['false', 'true', 'false']);
  assert.match(K.squash(K.byClass(p.view(), 'order')[0]), /cheapest first$/);
  assert.deepEqual(K.rows(p.view()).map(K.rowName), ['Denpasar Cineplex', 'Cinépolis Lippo Mall Kuta', 'Level 21 XXI'], 'lowest listed price first');
  assert.equal(new URL(p.location.href).searchParams.get('sort'), 'price', 'the link keeps it');
  assert.deepEqual(p.effects.at(-1), ['settled']);
});

test('Executive is described from evidence: big leather armchairs, nothing unverified', () => {
  // The cinema's photo shows individual leather armchairs with cupholders; "sofas" read as couches.
  assert.match(html, /Denpasar Cineplex Executive · photo ↗<\/a>: big leather armchairs with cupholders/, 'the chain is named as the rows name the cinema');
  assert.equal(K.S.EXPERIENCES.executive, 'Denpasar Cineplex Executive');
  assert.doesNotMatch(html, /sofa|not recliners|no served food/i);
});

// A control's tap box: its drawn height plus the invisible ring (::after with a negative inset) around it.
function tapHeight(selector) {
  const drawn = Number((rule(selector).match(/min-height: (\d+)px/) || [])[1] || 0);
  const at = css.indexOf(`\n${selector}::after {`);
  const ring = at < 0 ? 0 : (css.slice(at, css.indexOf('}', at)).match(/inset: -(\d+)px/) || [])[1];
  return drawn + 2 * Number(ring || 0);
}
test('chips and the sort switch are full-size controls (44 px tap boxes)', () => {
  assert.ok(tapHeight('.chip') >= 44, `.chip: ${tapHeight('.chip')}`);
  assert.ok(tapHeight('.seg button') >= 44, `.seg button: ${tapHeight('.seg button')}`);
});

test('"What do these mean?" beside the chips opens Settings on the room guide, unfolded and focused', () => {
  const guideButton = K.byKey(moviePage().view(), 'guide');
  assert.equal(K.squash(guideButton), 'What do these mean?');
  assert.equal(guideButton.props['aria-controls'], 'settings-menu');
  const p = moviePage();
  p.press('guide');
  assert.equal(p.effects.at(-1)[0], 'guide', 'the press asks the page to open the guide');
  assert.match(app, /guide:openRoomGuide/);
  assert.match(html, /<details id="room-guide" class="format-guide">\s*<summary>Big seats, big screen or regular\?<\/summary>/);
  const opened = [], focused = [], scrolled = [];
  const summary = {focus:options => focused.push(options)};
  const menu = {matches:() => false, showPopover:options => opened.push(options)};
  const guide = {open:false, querySelector:() => summary, scrollIntoView:options => scrolled.push(options)};
  const $ = id => ({'settings-menu':menu, 'room-guide':guide})[id];
  const source = app.slice(app.indexOf('function openRoomGuide('), app.indexOf('\n  }', app.indexOf('function openRoomGuide(')) + 4);
  const open = new Function('$', 'behavior', `${source}\nreturn openRoomGuide;`)($, () => 'instant');
  const button = {id:'guide'};
  open(button);
  assert.deepEqual(opened, [{source:button}], 'Settings opens, and focus can return to the button');
  assert.equal(guide.open, true);
  assert.deepEqual(focused, [{preventScroll:true}]);
  assert.deepEqual(scrolled, [{block:'start', behavior:'instant'}]);
  menu.matches = () => true;
  open(button);
  assert.equal(opened.length, 1, 'an open Settings is not reopened (that would throw)');
});

test('after a chip or Sort change, the chips and the first results stay on screen; the page never jumps to the top', () => {
  const source = app.slice(app.indexOf('function keepResultsInView('), app.indexOf('function closeMapIfOpen('));
  const run = (controlsTop, firstTop, isWide = false) => {
    const scrolled = [];
    const controls = {getBoundingClientRect:() => ({top:controlsTop}), scrollIntoView:options => scrolled.push(options)};
    const first = {getBoundingClientRect:() => ({top:firstTop})};
    const document = {querySelector:selector => (selector.startsWith('#view .controls') ? controls : first)};
    const $ = () => ({getBoundingClientRect:() => ({top:0, bottom:900})});
    new Function('document', '$', 'wide', 'innerHeight', 'PORTHOLE_COVER', 'RESULT_PEEK', 'behavior', `${source}\nreturn keepResultsInView;`)(
      document, $, () => isWide, 844, 172, 96, () => 'instant')();
    return scrolled;
  };
  assert.deepEqual(run(300, 500), [], 'already in view: nothing moves');
  assert.deepEqual(run(700, 882), [{block:'start', behavior:'instant'}], 'the first result fell below the phone screen');
  assert.deepEqual(run(40, 300), [{block:'start', behavior:'instant'}], 'the chips went under the porthole');
  assert.match(app, /settled:keepResultsInView/, 'every filter, chip and sort change runs it');
  assert.match(rule('.controls'), /scroll-margin-top: calc\(var\(--porthole\) \+ 52px\);/, 'phones stop it under the porthole and context bar');
});

test('room labels and showtimes do not look like buttons: no borders; the next showtime stays lit', () => {
  assert.doesNotMatch(rule('.kind'), /border:/);
  assert.doesNotMatch(rule('.t'), /border:/);
  assert.match(rule('.t.next'), /background: var\(--lamp\);/);
  const times = K.byClass(moviePage().view(), 't');
  assert.ok(times.every(node => node.tag === 'span' || K.hasClass(node, 'fold')), 'only the "N earlier" fold is a button');
});

test('the controls never widen a 320px phone: the language select and sort switch can shrink and wrap', () => {
  assert.match(rule('.select-wrap'), /min-width: 0;/);
  assert.match(rule('.select'), /max-width: 100%;/);
  assert.match(rule('.row-2'), /flex-wrap: wrap;/);
});
