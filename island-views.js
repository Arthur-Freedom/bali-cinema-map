'use strict';
// What the sheet shows, as plain data ({tag, props, children}): app.js turns it into the page, and the tests in
// scripts/ read the same tree in Node, so they check the words, order and state a person sees.
// Three views: the island (home), a movie and its cinemas, and a cinema's place page.
(function (root) {
  const U = root.CinemaShowtimes || (typeof require === 'function' ? require('./showtime-utils.js') : null);
  const S = root.CinemaIsland || (typeof require === 'function' ? require('./island-state.js') : null);
  const NO_LANGUAGE = 'Language not listed';
  // The source sites that can report a movie's spoken language: the language links to them and to no other site.
  const LANGUAGE_SOURCES = ['lsf.go.id', 'jadwalnonton.com', 'www.jadwalnonton.com', 'cmc-pictures.com', 'www.cgv.id', 'www.wikidata.org', 'en.wikipedia.org', 'id.wikipedia.org'];
  const AREA_ORDER = ['Kuta', 'Sunset Road', 'Jimbaran', 'Denpasar', 'Renon', 'Sanur'];
  const KINDS = ['big-seats', 'imax', 'regular'];
  const CHAIN_ROOMS = ['premiere', 'vip', 'executive'];
  const TRAILER_ID = /^[A-Za-z0-9_-]{11}$/;

  // ---------- the tree ----------
  function h(tag, props, ...children) {
    const kids = children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false && child !== '')
      .map(child => (typeof child === 'number' ? String(child) : child));
    return {tag, props:props || {}, children:kids};
  }
  function glyph(name, solid = false) {
    return h('svg', {ns:'svg', viewBox:solid ? '0 0 16 16' : '0 0 24 24', class:solid ? 'icon' : 'glyph',
      'aria-hidden':'true', focusable:'false'}, h('use', {ns:'svg', href:'#icon-' + name}));
  }

  // ---------- reading the data for the current state ----------
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const longDate = date => new Intl.DateTimeFormat('en-GB', {weekday:'short', day:'numeric', month:'short', timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
  const shortDate = date => new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
  function model(ctx) {
    const {state, data} = ctx;
    const early = state.day === 'tomorrow' && Boolean(data.nextDay);
    const listing = early ? data.nextDay : data.today;
    const clock = listing ? S.clockFor(state.at, listing.date, ctx.now) : null;
    const today = S.baliNow(ctx.now).date;
    // The first moment still shown: the clock, or now if that is later. Sessions before it fold away.
    const cut = clock ? Math.max(clock.ms - 1, clock.now ?? -Infinity) : 0;
    return {listing, early, clock, cut, today, movie:listing?.movies.find(movie => movie.id === state.movie) || null,
      cinema:data.byId.get(state.cinema) || null, offer:data.today ? U.nextDayInfo(data.today, today) : null};
  }
  // The screenings the filters keep, each with its cinema and its times split around the clock.
  function offersFor(ctx, m, {movie = '', cinema = '', kind = ctx.state.experience} = {}) {
    if (!m.listing) return [];
    const kept = new Set(m.listing.movies.filter(item => U.languageFilterKeeps(item, ctx.state.language)).map(item => item.id));
    return m.listing.screenings
      .filter(s => ctx.data.byId.has(s.cinemaId) && (movie ? s.movieId === movie : kept.has(s.movieId)) && (!cinema || s.cinemaId === cinema)
        && (!ctx.state.format || U.roomKind(s.format).name === ctx.state.format) && U.matchesMovieType(s.format, kind))
      .map(s => {
        const split = U.splitTimes(m.listing.date, s.times, m.clock.ms, m.clock.now);
        return {...s, cinema:ctx.data.byId.get(s.cinemaId), split, next:split.next};
      });
  }
  const distance = (ctx, cinema) => (ctx.state.origin ? S.distanceKm(cinema.coordinates, ctx.state.origin) : Infinity);
  const km = (ctx, cinema) => (ctx.state.origin ? `${distance(ctx, cinema).toFixed(1)} km` : '');
  const seatsWords = ctx => [...S.seatChoices(ctx.state.experience).values()].map(key => S.EXPERIENCES[key]).join(' or ');

  // ---------- small pieces ----------
  const keyed = (key, props) => ({...props, 'data-key':key});
  function link(ctx, text, changes, props = {}) {
    return h('a', {...props, href:ctx.hrefFor({...ctx.state, ...changes}), onclick:event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
      event.preventDefault();
      ctx.act.open(changes);
    }}, text);
  }
  // A link that leaves the site: https only, so a damaged listing can never put a script: or data: address in the page.
  // The ↗ is glued to the last word with a no-break space, so it never wraps onto a line of its own.
  const glueArrow = text => text.replace(/ ↗$/, '\u00a0↗');
  const external = (text, href, props = {}) => (/^https:\/\//.test(href || '') ? h('a', {...props, href, target:'_blank', rel:'noopener'}, glueArrow(text)) : h('span', {}, glueArrow(text)));
  function placeUrl(cinema) {
    // The cinema's own place page in Google Maps, never a route (owner, 18 Dec 2026). The ID pins the exact venue.
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cinema.name)}${cinema.googlePlaceId ? `&query_place_id=${encodeURIComponent(cinema.googlePlaceId)}` : ''}`;
  }
  // "Spoken in English ↗", linked to whoever reports it; never a claimed language for a movie without one.
  function languageLine(ctx, movie, {linked = true} = {}) {
    const codes = U.movieLanguageCodes(movie);
    if (!codes.length) {
      const filtered = ctx.state.language && ctx.state.language !== 'unknown' ? ` · may not be in ${U.languageName(ctx.state.language)}` : '';
      return h('span', {class:'unlisted'}, `${NO_LANGUAGE}${filtered}`);
    }
    const label = codes.map(U.languageName).join(', ');
    let url = null;
    try { url = new URL(movie.languageInfo?.sourceUrl); } catch { url = null; }
    const allowed = linked && url && url.protocol === 'https:' && LANGUAGE_SOURCES.includes(url.hostname);
    return h('span', {class:'spoken'}, 'Spoken in ', allowed
      ? external(`${label} ↗`, url.href, {title:`Language reported by ${movie.languageInfo.sourceName}`}) : h('b', {}, label));
  }
  const showCount = (offers, period = 'later') => offers.reduce((n, o) => n + o.split[period].length, 0);
  const priceOf = offer => Number.isFinite(offer.price) ? U.rupiah(offer.price) : 'Price not listed';
  const languageOf = movie => U.movieLanguageCodes(movie).map(U.languageName).join(', ') || NO_LANGUAGE;
  const shared = labels => new Set(labels).size === 1 ? labels[0] : '';
  function roomButton(ctx, format, key) {
    const room = U.roomKind(format);
    const icon = room.room === 'magnify8' ? room.room : room.kind;
    return h('button', keyed('explain:' + key, {type:'button', class:'room-label',
      'aria-expanded':String(ctx.ui.expanded.has('explain:' + key)), onclick:() => ctx.act.fold('explain:' + key)}),
      h('span', {class:'room-name'}, icon === 'other' ? null : glyph(icon), room.name, glyph('info')),
      room.note ? h('span', {class:'room-note'}, room.note[0].toUpperCase() + room.note.slice(1)) : null);
  }
  function definition(ctx, format, key) {
    if (!ctx.ui.expanded.has('explain:' + key)) return null;
    const room = U.roomKind(format);
    const item = ctx.data.rooms?.get(room.name);
    return h('div', {class:'room-definition'},
      h('strong', {}, room.name + ' · ' + U.SEAT_KINDS[room.kind]),
      h('p', {}, item?.description || 'Check with the cinema for details about this room.'),
      link(ctx, 'Find ' + room.name + ' across Bali ›', {movie:'', cinema:'', experience:'', format:room.name}),
      item?.photo ? external('Room photo ↗', item.photo) : null);
  }
  function roomRow(ctx, m, offer, key, showPrice, first, lowest = false) {
    return h('div', {class:'room'}, h('div', {class:'room-info'}, roomButton(ctx, offer.format, key),
      showPrice ? h('span', {class:'price'}, priceOf(offer), lowest ? h('small', {class:'lowest'}, 'Lowest listed') : null) : null),
      times(ctx, m, offer, key, first), definition(ctx, offer.format, key));
  }
  // A room's showtimes: earlier ones fold into "N earlier"; started ones are struck through wherever they show.
  function times(ctx, m, offer, key, first) {
    const {earlier, later, next} = offer.split;
    const open = ctx.ui.expanded.has(key);
    const chip = session => (session.past
      ? h('span', {class:'t past', title:'Already started'}, session.time, h('span', {class:'sr-only'}, ' (started)'))
      : session === next && session.start === first ? h('span', {class:'t next'}, h('span', {class:'sr-only'}, m.early ? 'First: ' : 'Next: '), session.time) : h('span', {class:'t'}, session.time));
    return h('div', {class:'times'},
      earlier.length ? h('button', keyed(`fold:${key}`, {type:'button', class:'t fold', 'aria-expanded':String(open), onclick:() => ctx.act.fold(key)}),
        open ? 'Hide earlier' : `${earlier.length} earlier`) : null,
      open ? earlier.map(chip) : null,
      later.map(chip),
      !later.length ? h('span', {class:'t none'}, m.clock.isToday || m.clock.isPast ? 'Done today' : 'Nothing later') : null);
  }
  function notice(text, ...actions) { return h('div', {class:'notice', role:'status'}, h('p', {}, text), actions.length ? h('p', {class:'notice-actions'}, actions) : null); }
  const button = (key, text, onclick, cls = 'link-btn') => h('button', keyed(key, {type:'button', class:cls, onclick}), text);

  // The one notice about the day: listings that are not today's, today's sessions all started, or early listings.
  function dayNotice(ctx, m, {allStarted = false, subject = ''} = {}) {
    if (ctx.ui.dayProblem && !m.early) return notice(ctx.ui.dayProblem);
    if (m.early) return null;
    const offer = m.offer;
    const tomorrow = offer ? button('see-next', `See ${offer.label.toLowerCase()}’s early listings (${plural(offer.movieIds.length, 'movie')})`, () => ctx.act.day('tomorrow'), 'btn small') : null;
    if (m.listing.date !== m.today) return h('div', {class:'notice is-stale', role:'status'}, h('p', {}, U.scheduleNotice(m.listing.date, m.today)), tomorrow ? h('p', {class:'notice-actions'}, tomorrow) : null);
    if (!allStarted) return null;
    const text = m.clock.set ? `Nothing${subject} starts after ${m.clock.label} today.` : U.scheduleNotice(m.listing.date, m.today, {allStarted:true, subject, presale:Boolean(tomorrow)});
    return notice(text, tomorrow, m.clock.set && m.clock.isToday ? button('back-now', 'Back to now', () => ctx.act.set({at:null}), 'btn small') : null);
  }

  // ---------- controls ----------
  const infoButton = () => h('button', {type:'button', class:'info-btn', popovertarget:'honest', 'aria-label':'Listing information'}, glyph('info'), ' Listings info');
  function seatChips(ctx, offers, by) {
    const counts = U.countSeatKinds(offers, by);
    const selected = S.seatChoices(ctx.state.experience);
    const kinds = counts.other || selected.has('other') ? [...KINDS, 'other'] : KINDS;
    const labels = {'big-seats':'Big seats', imax:'IMAX', regular:'Regular', other:'Other'};
    return h('div', {class:'seats', role:'group', 'aria-labelledby':'seats-label'},
      h('span', {class:'sr-only', id:'seats-label'}, 'Seats & screen'),
      kinds.map(kind => {
        const pressed = selected.has(kind), count = counts[kind] || 0;
        const name = kind === 'imax' ? 'Big screen · IMAX' : U.SEAT_KINDS[kind];
        return h('button', keyed('seat:' + kind, {
          type:'button', class:'chip chip-kind', 'aria-pressed':String(pressed),
          'aria-label':name + ', ' + plural(count, by === 'movieId' ? 'movie' : 'cinema'),
          'data-help':kind, 'aria-disabled':String(!count && !pressed),
          onclick:() => { if (count || pressed) ctx.act.seats(kind, 'kind'); },
        }), pressed ? glyph('check') : kind === 'other' ? null : glyph(kind), labels[kind]);
      }));
  }
  function chainMenu(ctx, offers, by) {
    const selected = S.seatChoices(ctx.state.experience).get('big-seats');
    if (!selected) return null;
    const label = selected === 'big-seats' ? 'All chains' : S.EXPERIENCES[selected].split(' ').at(-1);
    return h('div', {class:'chain-menu'},
      h('button', keyed('chains', {type:'button', class:'chain-trigger', popovertarget:'big-rooms',
        'aria-label':'Big seats by chain, ' + label}), label, glyph('down')),
      h('div', {id:'big-rooms', popover:'auto', role:'group', 'aria-label':'Big seats by chain'},
        ['big-seats', ...CHAIN_ROOMS].map(room => {
          const count = new Set(offers.filter(offer => U.matchesMovieType(offer.format, room)).map(offer => offer[by])).size;
          const text = room === 'big-seats' ? 'All chains' : S.EXPERIENCES[room];
          return h('button', keyed(room === 'big-seats' ? 'all-chains' : 'seat:' + room, {
            type:'button', class:'chip-room', disabled:!count && selected !== room && room !== 'big-seats',
            'aria-pressed':String(selected === room), 'aria-label':text + ', ' + plural(count, by === 'movieId' ? 'movie' : 'cinema'),
            onclick:event => { event.currentTarget.closest?.('[popover]')?.hidePopover(); ctx.act.seats(room, 'room'); },
          }), text, h('small', {}, count));
        })));
  }
  function languageSelect(ctx, m) {
    const codes = new Set(m.listing.movies.flatMap(U.movieLanguageCodes));
    const value = ctx.state.language;
    if (value && value !== 'unknown') codes.add(value);
    const options = [['', 'Any language'], ...[...codes].sort((a, b) => U.languageName(a).localeCompare(U.languageName(b))).map(code => [code, U.languageName(code)])];
    if (value === 'unknown' || m.listing.movies.some(movie => !U.movieLanguageCodes(movie).length)) options.push(['unknown', NO_LANGUAGE]);
    const label = options.find(([code]) => code === value)[1];
    return h('label', {class:'select-wrap' + (value ? ' filtered' : ''), title:label},
      glyph('globe'), h('span', {'aria-hidden':'true'}, !value ? 'Any' : value === 'unknown' ? '?' : value.toUpperCase()), glyph('down'),
      h('select', keyed('language', {class:'select', 'aria-label':'Spoken language', value, onchange:event => ctx.act.set({language:event.currentTarget.value})}),
        options.map(([code, text]) => h('option', {value:code}, text))));
  }
  function filters(ctx, m, offers, by) {
    return h('div', {class:'filter-strip'}, seatChips(ctx, offers, by), languageSelect(ctx, m),
      h('button', keyed('guide', {type:'button', class:'guide-link link-btn', popovertarget:'settings-menu',
        'aria-label':'Room guide'}), glyph('info'), h('span', {}, 'Room guide')));
  }
  function sortControl(ctx) {
    return h('div', {class:'seg', role:'group', 'aria-label':'Sort cinemas'},
      Object.entries(S.SORTS).map(([sort, label]) => h('button', keyed(`sort:${sort}`, {type:'button', 'aria-pressed':String(ctx.state.sort === sort), onclick:() => ctx.act.sort(sort)}), label)));
  }
  // Nearest needs a starting point: one compact card, with the area chips, your location and the map.
  function wherePrompt(ctx, popup = false) {
    const id = popup ? 'location-title' : 'where-title';
    return h('section', {class:'where', 'aria-labelledby':id},
      // No second line: the order line under the card already says "soonest first until you pick a starting point".
      h('h3', {id}, popup ? 'Location' : 'Nearest from where?'),
      h('div', {class:'chips where-chips'},
        button('locate', [glyph('locate', true), 'Use my location'], () => ctx.act.locate(), 'chip chip-action'),
        S.AREAS.map(area => h('button', keyed(`area:${area.id}`, {type:'button', class:'chip', 'data-area':area.id, onclick:() => ctx.act.area(area.id)}), area.name))),
      popup && ctx.state.origin ? button('clear-origin', 'Clear location', () => ctx.act.clearOrigin(), 'chip') : null,
      ctx.ui.whereStatus ? h('p', {class:'where-status', role:'status'}, ctx.ui.whereStatus) : null);
  }
  function originLine(ctx) {
    const origin = ctx.state.origin;
    return h('p', {class:'origin-line'}, glyph('pin', true),
      h('span', {}, 'From ', h('b', {}, origin.name), origin.kind === 'area' ? ' (area centre)' : '', ' · straight lines'),
      button('change-origin', 'Change', () => ctx.act.clearOrigin()));
  }

  // ---------- rows: the list is the map's legend ----------
  // Use whole words so, for example, a place in the middle of a brand isn't truncated.
  function withoutWords(name, phrase) {
    const words = name.trim().split(/\s+/);
    const target = phrase.toLowerCase().split(/\s+/);
    const index = words.findIndex((_, start) => target.every((part, i) => words[start + i]?.toLowerCase() === part));
    if (index >= 0 && words.length > target.length) words.splice(index, target.length);
    return words.join(' ');
  }
  function cinemaParts(cinema) {
    const chain = cinema.chain === 'Independent' ? '' : cinema.chain;
    const title = withoutWords(cinema.name, cinema.area);
    let branch = chain ? withoutWords(title, chain) : title;
    // E.g. Lippo Plaza Sunset in Sunset Road.
    const suffix = branch.split(' ').at(-1);
    if (branch !== suffix && cinema.area.toLowerCase().startsWith(suffix.toLowerCase() + ' ')) {
      branch = branch.slice(0, -suffix.length - 1);
    }
    return {chain, branch, title:chain ? chain + ' ' + branch : branch};
  }
  function cinemaRow(ctx, cinema, {next, body, changes}) {
    const {chain, branch} = cinemaParts(cinema);
    const label = [h('span', {class:'badge', 'aria-hidden':'true'}, cinema.number),
      h('span', {class:'cine-head'}, chain ? h('span', {class:'chain-name'}, chain + ' ') : null, branch),
      h('span', {class:'meta'}, cinema.area, ctx.state.origin ? h('span', {}, km(ctx, cinema)) : null),
      next, h('span', {'aria-hidden':'true', class:'chev'}, '›')];
    return h('li', keyed('row:' + cinema.id, {class:'cine', 'data-cinema':cinema.id, style:'--chain:var(--' + chainKey(cinema.chain) + ')'}),
      link(ctx, label, changes, {class:'cine-link', 'data-key':'cinema:' + cinema.id}), body);
  }
  function backLink(ctx, label, fallback) {
    if (!ctx.previous) return link(ctx, label, fallback, {class:'back', 'data-key':'back'});
    const c = ctx.data.byId.get(ctx.previous.cinema);
    const movie = [ctx.data.today, ctx.data.nextDay].flatMap(list => list?.movies || []).find(item => item.id === ctx.previous.movie);
    const name = c ? cinemaParts(c).branch : movie?.title;
    return h('a', {class:'back', 'data-key':'back', href:ctx.hrefFor(ctx.previous), onclick:event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
      event.preventDefault();
      ctx.act.back();
    }}, name ? '← ' + name : '← All cinemas');
  }
  const chainKey = chain => ({XXI:'xxi', 'Cinépolis':'cinepolis'}[chain] || 'independent');
  function areaGroups(cinemas) {
    const areas = [...new Set(cinemas.map(cinema => cinema.area))]
      .sort((a, b) => ((AREA_ORDER.indexOf(a) + 1 || 99) - (AREA_ORDER.indexOf(b) + 1 || 99)) || a.localeCompare(b));
    return areas.map(area => [area, cinemas.filter(cinema => cinema.area === area).sort((a, b) => a.number - b.number)]);
  }

  // ---------- the island: what's on from the clock, everywhere ----------
  function renderHome(ctx, m) {
    const head = [];
    if (ctx.state.movie && !m.movie) head.push(notice(m.early ? 'That movie isn’t on presale for tomorrow yet.' : 'The linked movie isn’t in these listings.'));
    if (!m.listing) return renderNoListings(ctx, head);
    const movies = m.listing.movies.filter(movie => U.languageFilterKeeps(movie, ctx.state.language));
    const choices = offersFor(ctx, m, {kind:''});
    const all = choices.filter(s => U.matchesMovieType(s.format, ctx.state.experience));
    // Under one language, movies whose language is not listed come last: reachable, never presented as in it.
    const unlisted = movie => !U.matchesMovieLanguage(movie, ctx.state.language);
    const summaries = U.summarizeMovies(movies, all, m.listing.date, m.cut)
      .sort((a, b) => Number(unlisted(a.movie)) - Number(unlisted(b.movie)));
    const nothingLeft = summaries.length && !summaries.some(item => item.next);
    const finished = nothingLeft && !m.clock.set && !m.early && m.listing.date === m.today && !ctx.ui.dayProblem;
    if (finished) {
      const count = m.offer && plural(m.offer.movieIds.length, 'movie');
      head.push(h('div', {class:'day-end'},
        h('h2', {id:'view-title', tabindex:'-1'}, 'Done today'),
        m.offer ? h('button', keyed('see-next', {type:'button', onclick:() => ctx.act.day('tomorrow'),
          'aria-label':`See tomorrow’s early listings (${count})`}),
          `Tomorrow · ${count} →`) : null));
    } else {
      head.push(h('h2', {class:nothingLeft || !summaries.length ? 'headline' : 'sr-only', id:'view-title', tabindex:'-1'},
        nothingLeft ? (m.clock.set ? 'Nothing left after ' + m.clock.label : 'Nothing left today') :
          !summaries.length ? 'No movies match these filters' : m.early ? 'On presale for ' + longDate(m.listing.date) : 'What’s on from ' + m.clock.label),
        dayNotice(ctx, m, {allStarted:Boolean(nothingLeft)}));
    }
    if (!summaries.length && !ctx.state.format) head.push(notice('Try another filter.',
      ctx.state.language ? button('reset-language', 'Show any language', () => ctx.act.set({language:''})) : null,
      ctx.state.experience ? button('reset-seats', 'Show any seats or screen', () => ctx.act.set({experience:''})) : null));
    return [...head, h('div', {class:'controls'}, filters(ctx, m, choices, 'movieId')),
      movieRail(ctx, m, summaries),
      chainMenu(ctx, choices, 'movieId'),
      h('div', {class:'list-heading'}, h('h2', {}, 'Cinemas by area'),
        finished ? h('span', {class:'earlier-count'}, 'Earlier shows') : [h('span', {}, 'Shows'), h('span', {}, 'Next')]),
      islandRows(ctx, m, all, finished)];
  }
  function movieRail(ctx, m, movies) {
    if (!movies.length) return null;
    const open = ctx.ui.expanded.has('more-movies');
    return h('ul', {class:'rail', 'aria-label':m.early ? 'Movies on presale' : 'Movies'},
      movies.map(({movie, next}, i) => h('li', {hidden:i > 1 && !open},
        link(ctx, [h('span', {class:'card-title'}, movie.title), h('span', {'aria-hidden':'true'}, ' ›'),
          h('span', {class:'sr-only'}, ' · ' + (next?.time || 'Done today')),
          h('span', {class:!U.movieLanguageCodes(movie).length && ctx.state.language ? 'unlisted' : 'sr-only'}, ' · ' + languageOf(movie))],
          {movie:movie.id, cinema:''}, {class:'movie-card', 'data-key':'movie:' + movie.id}))),
      movies.length > 2 ? h('li', {}, h('button', keyed('more-movies', {type:'button', 'aria-expanded':String(open),
        onclick:() => ctx.act.fold('more-movies')}), open ? 'Less' : '+' + plural(movies.length - 2, 'movie'))) : null);
  }
  // A single link opens the complete schedule. Both columns use the exact same cutoff.
  function islandRows(ctx, m, all, finished = false) {
    const list = h('ol', {class:'rows', id:'cinema-rows', 'aria-label':'Cinemas by area'});
    for (const [, cinemas] of areaGroups(ctx.data.cinemas)) {
      for (const cinema of cinemas) {
        const offers = all.filter(o => o.cinemaId === cinema.id);
        if (!offers.length && m.listing) continue;
        const first = offers.map(o => o.next).filter(Boolean).sort((a,b) => a.start - b.start)[0];
        const next = finished ? h('span', {class:'earlier-count'}, showCount(offers, 'earlier'),
          h('span', {class:'sr-only'}, ' earlier shows')) : m.listing ? [h('span', {class:'count'}, showCount(offers)),
          h('span', {class:first ? 'next' : 'next done'}, first ? first.time : 'Done today')] : null;
        list.children.push(cinemaRow(ctx, cinema, {changes:{cinema:cinema.id, movie:''}, next}));
      }
    }
    return list;
  }
  function renderNoListings(ctx, head) {
    return [...head, h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, 'Bali’s cinemas'),
      notice('Movie listings could not load. ', external('Browse current Bali schedules ↗', 'https://jadwalnonton.com/bioskop/di-bali/'),
        button('retry-listings', 'Try again', () => ctx.act.reload(), 'btn small')),
      h('div', {class:'list-heading'}, h('h2', {}, 'Cinemas by area'), infoButton()), islandRows(ctx, model(ctx), [])];
  }

  // A still from the movie's trailer, saved with the site when it is published (scripts/fetch_stills.cjs), so the
  // page never asks YouTube for an image. Never on the first paint: only once the listings have painted (ctx.ui.stills),
  // and a missing still leaves the sea-coloured card as it was.
  function still(ctx, movie) {
    const id = movie.trailerYouTubeId;
    if (!ctx.ui.stills || !TRAILER_ID.test(id || '')) return null;
    return h('img', {src:`./stills/${id}.jpg`, alt:'', loading:'lazy', decoding:'async', width:'320', height:'180',
      'data-keep':`still:${id}`, onerror:event => event.currentTarget.remove()});
  }
  // The trailer: a still and a play button until pressed; YouTube's player (0.3–1.2 MB) loads only then.
  function trailer(ctx, movie) {
    const id = movie.trailerYouTubeId;
    if (!TRAILER_ID.test(id || '')) return null;
    if (ctx.ui.trailer === movie.id) {
      return h('div', {class:'trailer playing', 'data-keep':`trailer:${id}`},
        h('iframe', {src:`https://www.youtube.com/embed/${id}?rel=0&autoplay=1`, title:`${movie.title} trailer`, allowfullscreen:true,
          allow:'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share', referrerpolicy:'strict-origin-when-cross-origin'}));
    }
    return h('button', keyed('trailer', {type:'button', class:'trailer', 'aria-label':`Play trailer: ${movie.title}`, onclick:() => ctx.act.trailer(movie.id)}),
      still(ctx, movie),
      h('span', {class:'play'}, glyph('play', true), 'Trailer'));
  }

  // ---------- a movie: where it plays, in Soonest, Cheapest or Nearest order ----------
  function renderMovie(ctx, m) {
    const movie = m.movie;
    const languageKeeps = U.languageFilterKeeps(movie, ctx.state.language);
    const everything = offersFor(ctx, m, {movie:movie.id, kind:''});
    const matching = languageKeeps ? everything.filter(offer => U.matchesMovieType(offer.format, ctx.state.experience)) : [];
    const offers = matching.some(o => o.next) ? matching.filter(o => o.next) : matching;
    // Nearest stays chosen (and in the link) while there is no starting point; the cinemas come soonest first until then.
    const waiting = ctx.state.sort === 'distance' && !ctx.state.origin;
    const sort = waiting ? 'time' : ctx.state.sort;
    const groups = U.groupOffersByCinema(offers, sort, cinema => distance(ctx, cinema));
    const waitingFor = waiting ? wherePrompt(ctx) : ctx.state.origin ? originLine(ctx) : null;
    const active = offers.filter(o => o.next);
    const first = Math.min(...active.map(o => o.next.start));
    const prices = active.map(o => o.price).filter(Number.isFinite);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const allStarted = groups.length > 0 && !active.length;
    const playing = ctx.ui.trailer === movie.id;
    return [
      // The way back comes first and looks like a button (owner, 18 Dec 2026: a line of text was missed).
      h('nav', {class:'view-nav', 'aria-label':'Back'}, backLink(ctx, '← All movies', {movie:'', cinema:''}), h('span', {class:'venue-count'}, plural(groups.length, 'cinema'))),
      h('div', {class:`movie-head${playing || !TRAILER_ID.test(movie.trailerYouTubeId || '') ? ' no-still' : ''}`}, playing ? null : trailer(ctx, movie),
        h('div', {}, h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, movie.title),
          h('p', {class:'lang-line'}, languageLine(ctx, movie), movie.url ? [h('span', {'aria-hidden':'true'}, ' · '),
            external('Listing ↗', `${movie.url.replace(/\/$/, '')}/di-bali/`)] : null))),
      playing ? trailer(ctx, movie) : null,
      h('div', {class:'controls'}, filters(ctx, m, languageKeeps ? everything : [], 'cinemaId'),
        chainMenu(ctx, everything, 'cinemaId'), sortControl(ctx)),
      waitingFor, dayNotice(ctx, m, {allStarted, subject:' for this movie'}),
      active.length ? h('p', {class:'order'}, plural(showCount(offers), 'show') + ' · ' +
        (waiting ? 'Soonest first until you pick a starting point' : S.SORTS[sort].toLowerCase() + ' first')) : null,
      groups.length ? movieRows(ctx, m, movie, groups, {first, low, high}) : excluded(ctx, movie, languageKeeps, everything.length),
    ];
  }
  function movieRows(ctx, m, movie, groups, {first, low, high}) {
    return h('ol', {class:'rows', id:'comparison-rows', 'aria-label':'Cinemas showing ' + movie.title}, groups.map(group => {
      const price = shared(group.offers.map(priceOf));
      const cheapest = offer => offer.next && offer.price === low && high !== low;
      const next = price ? h('span', {class:'price'}, price,
        group.offers.some(cheapest) ? h('small', {class:'lowest'}, 'Lowest listed') : null) : null;
      return cinemaRow(ctx, group.cinema, {changes:{cinema:group.cinema.id}, next,
        body:h('div', {class:'rooms'}, group.offers.map(offer =>
          roomRow(ctx, m, offer, movie.id + '|' + group.cinema.id + '|' + offer.format, !price, first, cheapest(offer))))});
    }));
  }
  // When a filter leaves the picked movie without rows, say which filter and offer a one-tap reset.
  function excluded(ctx, movie, languageKeeps, listed) {
    if (!listed) return notice('No listings for this movie in the saved schedule.');
    if (!languageKeeps) {
      const known = U.movieLanguageCodes(movie).map(U.languageName).join(', ');
      return notice(ctx.state.language === 'unknown' ? `${movie.title} has a listed language: ${known}.` : `${movie.title} is not listed in ${U.languageName(ctx.state.language)}.`,
        button('reset-language', 'Show any language', () => ctx.act.set({language:''}), 'btn small'));
    }
    return notice(`No listings for ${movie.title} in ${seatsWords(ctx)}.`, button('reset-seats', 'Show any seats or screen', () => ctx.act.set({experience:''}), 'btn small'));
  }

  // ---------- a cinema: a real place page ----------
  function renderCinema(ctx, m) {
    const cinema = m.cinema;
    const {title} = cinemaParts(cinema);
    const view = [
      h('nav', {class:'view-nav cinema-nav', 'aria-label':'Cinema links'},
        backLink(ctx, m.movie ? '← ' + m.movie.title : '← All cinemas', {cinema:'', movie:m.movie?.id || ''}),
        h('a', {class:'maps-link', href:placeUrl(cinema), target:'_blank', rel:'noopener'}, glyph('pin', true), 'Google Maps'),
        external('Check listing ↗', cinema.scheduleUrl)),
      h('div', {class:'place-head', style:'--chain:var(--' + chainKey(cinema.chain) + ')'}, h('span', {class:'badge', 'aria-hidden':'true'}, cinema.number),
        h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, title, h('span', {class:'locality'}, ' · ' + cinema.area))),
    ];
    if (!m.listing) return [...view, notice('Movie listings could not load. Check listing ↗ has this cinema’s movies and prices.')];
    const movies = new Map(m.listing.movies.map(movie => [movie.id, movie]));
    const here = offersFor(ctx, m, {cinema:cinema.id}).filter(o => movies.has(o.movieId));
    const films = new Map();
    here.forEach(offer => films.set(offer.movieId, [...(films.get(offer.movieId) || []), offer]));
    const firstStart = id => Math.min(...films.get(id).map(offer => offer.next?.start ?? Infinity));
    const order = [...films.keys()].sort((a, b) => (a === ctx.state.movie ? -1 : b === ctx.state.movie ? 1 : 0) || firstStart(a) - firstStart(b) || movies.get(a).title.localeCompare(movies.get(b).title));
    const price = shared(here.map(priceOf));
    const language = shared(order.map(id => languageOf(movies.get(id))));
    const summary = [plural(showCount(here), 'show'), language, price, km(ctx, cinema)].filter(Boolean);
    view.push(h('div', {class:'schedule-heading'}, h('span', {}, summary.join(' · ')),
      here.length ? button('view-order', [glyph('clock'), ctx.state.byTime ? 'By movie' : 'By time'],
        () => ctx.act.set({byTime:!ctx.state.byTime})) : null));
    const choices = offersFor(ctx, m, {cinema:cinema.id, kind:''});
    view.push(h('div', {class:'controls'}, filters(ctx, m, choices, 'movieId'), chainMenu(ctx, choices, 'movieId')));
    view.push(dayNotice(ctx, m, {allStarted:here.length > 0 && here.every(offer => !offer.next)}));
    if (!order.length) return [...view, notice('Nothing listed here with these filters.',
      ctx.state.experience ? button('reset-seats', 'Show any seats or screen', () => ctx.act.set({experience:''})) : null,
      ctx.state.language ? button('reset-language', 'Show any language', () => ctx.act.set({language:''})) : null)];
    const first = Math.min(...order.map(firstStart));
    if (ctx.state.byTime) {
      const sessions = here.flatMap(offer => [...offer.split.earlier, ...offer.split.later].map(session => ({...session, offer})))
        .sort((a,b) => a.start - b.start || a.offer.price - b.offer.price);
      const earlier = sessions.length - showCount(here);
      const key = 'prior:' + cinema.id;
      const expanded = ctx.ui.expanded.has(key);
      if (earlier) view.push(button(key, expanded ? 'Hide earlier' : plural(earlier, 'earlier show'), () => ctx.act.fold(key), 'btn small'));
      for (const {time, start, offer, past} of sessions.slice(expanded ? 0 : earlier)) {
        const movie = movies.get(offer.movieId);
        const id = [cinema.id, movie.id, offer.format, time].join('|');
        view.push(h('div', keyed('time:' + id, {class:'time-row'}),
          h('span', {class:'t' + (past ? ' past' : start === first ? ' next' : '')}, time),
          h('div', {}, link(ctx, movie.title + ' ›', {movie:movie.id, cinema:''}),
            !language ? h('small', {}, languageOf(movie)) : null),
          h('div', {}, roomButton(ctx, offer.format, id), !price ? h('small', {}, priceOf(offer)) : null),
          definition(ctx, offer.format, id)));
      }
      return view;
    }
    for (const id of order) {
      const film = movies.get(id);
      const rooms = films.get(id).sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
      view.push(h('section', keyed('film-block:' + id, {class:'film-block'}),
        h('h3', {class:'film-title'}, link(ctx, [film.title, h('span', {}, 'Compare ›')], {movie:id, cinema:''},
          {'data-key':'film:' + id, 'aria-label':film.title + ' · Compare cinemas'})),
        !language ? h('span', {class:'film-language'}, languageOf(film)) : null,
        h('div', {class:'rooms'}, rooms.map(o => roomRow(ctx, m, o, cinema.id + '|' + id + '|' + o.format, !price, first)))));
    }
    return view;
  }
  function renderFailure(ctx) {
    return [h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, 'Bali’s cinemas'),
      h('div', {class:'notice is-stale', role:'alert'}, h('p', {}, 'Cinema data could not load. Check your connection and try again.'),
        h('p', {class:'notice-actions'}, external('Open the source listing ↗', 'https://jadwalnonton.com/bioskop/di-bali/'),
          button('retry-data', 'Try again', () => ctx.act.reload(), 'btn small')))];
  }

  // ---------- the sheet ----------
  function renderView(ctx) {
    const m = model(ctx);
    const chip = ctx.state.format ? button('remove-format', ctx.state.format + ' ×', () => ctx.act.set({format:''}), 'chip') : null;
    const body = m.cinema ? renderCinema(ctx, m) : m.movie ? renderMovie(ctx, m) : renderHome(ctx, m);
    let date = 'Locations';
    if (m.listing) {
      const day = U.dayLabel(m.listing.date, m.today);
      const label = m.clock.isPast && day !== 'Yesterday' ? 'Saved listings' : day;
      date = m.early ? longDate(m.listing.date) + ' · WITA · Early listings' : label + ' · ' + shortDate(m.listing.date) + ' · WITA';
    }
    return h('div', {}, chip, body, h('div', {class:'listing-foot'}, h('span', {class:'listing-day'}, date), infoButton())).children;
  }
  // The page title says where you are.
  function pageTitle(ctx) {
    const m = model(ctx);
    const place = m.cinema ? m.cinema.name : m.movie ? m.movie.title : '';
    return place ? `${place} · Bali cinema map` : 'Bali cinema map';
  }
  // The honest footer: the listings' day and source, never implying live seats.
  function renderFooter(ctx) {
    const m = model(ctx);
    if (!m.listing) return [h('p', {}, 'Cinema locations: JadwalNonton’s Bali listing, checked 5 Oct 2026, and OpenStreetMap.')];
    const accuracy = {mall:'The pin marks the mall that hosts the cinema.', approximate:'Approximate pin · Google Maps shows the cinema itself.'}[m.cinema?.accuracy];
    const refreshed = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Asia/Makassar'}).format(new Date(m.listing.refreshedAt));
    const checked = m.early ? `early listings from ${plural(new Set(m.listing.screenings.map(s => s.cinemaId)).size, 'cinema')}` : `${(m.listing.sources || []).length} cinema schedules checked`;
    return [
      h('strong', {}, 'About these listings'),
      accuracy ? h('p', {}, accuracy) : null,
      m.early ? h('p', {}, 'Only movies already on presale are listed. More are usually added on the day.') : null,
      h('p', {}, `${m.early ? 'Presale listings' : 'Listings'} for ${longDate(m.listing.date)} · Source: JadwalNonton · ${checked} · refreshed ${refreshed} WITA.`),
      h('p', {}, 'Times and prices are what the cinemas publish, not live seat availability. A listed price can follow the first showtime, so the final price may differ. Distances are straight lines.'),
    ].filter(Boolean);
  }
  // The thin bar under the porthole: what you are looking at.
  function contextLine(ctx) {
    const m = model(ctx);
    const what = m.cinema ? m.cinema.name : m.movie ? m.movie.title : m.early ? 'On presale' : 'All movies';
    const when = m.clock ? (m.early ? longDate(m.listing.date) : `from ${m.clock.label}`) : '';
    return {what, detail:[when, m.movie && !m.cinema ? S.SORTS[ctx.state.sort] : ''].filter(Boolean).join(' · ')};
  }

  // ---------- the map's pins: each says what you can see there next ----------
  // "Avengers: Doomsday" → "Avengers" on a pin, unless another listed movie shares that first part.
  function shortTitle(title, movies) {
    const head = title.split(/:\s/)[0].trim();
    const shared = movies.filter(movie => movie.title.split(/:\s/)[0].trim() === head).length > 1;
    const name = head.length >= 3 && !shared ? head : title;
    return name.length > 18 ? `${name.slice(0, name.lastIndexOf(' ', 17) > 8 ? name.lastIndexOf(' ', 17) : 17)}…` : name;
  }
  function pinModel(ctx, {wide = false} = {}) {
    const m = model(ctx);
    const pins = new Map();
    const relevant = m.listing ? offersFor(ctx, m, {movie:m.movie?.id || ''}) : [];
    for (const cinema of ctx.data.cinemas) {
      if (!m.listing) { pins.set(cinema.id, {on:false, plain:true, done:false, time:'', start:Infinity, sub:'', label:`${cinema.number}, ${cinema.name}`, seat:false}); continue; }
      const mine = relevant.filter(offer => offer.cinemaId === cinema.id);
      const first = U.cinemaSessions(mine, cinema.id, m.listing?.date, m.clock?.ms, m.clock?.now)[0] || null;
      const title = first ? m.listing.movies.find(movie => movie.id === first.screening.movieId)?.title || '' : '';
      const sub = !first ? '' : m.movie ? (Number.isFinite(first.screening.price) ? U.shortRupiah(first.screening.price) : '')
        : wide ? shortTitle(title, m.listing.movies) : '';
      const label = `${cinema.number}, ${cinema.name}${first ? `: ${m.movie ? m.movie.title : title} next at ${first.time}` : mine.length ? ': no more shows today' : m.movie ? `: not showing ${m.movie.title}` : ''}`;
      // A cinema whose shows are all over is quiet (no label): at night "Done today" on every pin was clutter.
      pins.set(cinema.id, {on:Boolean(first), done:mine.length > 0 && !first, time:first?.time || '', start:first?.start ?? Infinity, sub, label,
        seat:Boolean(first) && U.roomKind(first.screening.format).kind === 'big-seats'});
    }
    return pins;
  }
  // Which cinemas the camera frames: one cinema, a movie's cinemas, or the island.
  function cameraIds(ctx) {
    const m = model(ctx);
    if (m.cinema) return [m.cinema.id];
    if (m.movie) {
      const ids = [...new Set(offersFor(ctx, m, {movie:m.movie.id}).map(offer => offer.cinemaId))];
      if (ids.length) return ids;
    }
    return ctx.data.cinemas.map(cinema => cinema.id);
  }

  const api = {h, model, wherePrompt, renderView, renderFailure, renderFooter, pageTitle, contextLine, pinModel, cameraIds, placeUrl, NO_LANGUAGE, LANGUAGE_SOURCES};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CinemaViews = api;
})(typeof window !== 'undefined' ? window : globalThis);
