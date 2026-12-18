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
  const svg = (viewBox, d, cls = 'icon') => h('svg', {ns:'svg', viewBox, class:cls, 'aria-hidden':'true', focusable:'false'}, h('path', {ns:'svg', d, fill:'currentColor'}));
  const ICON = {
    pin:'M8 1a5 5 0 0 1 5 5c0 4-5 9-5 9S3 10 3 6a5 5 0 0 1 5-5zm0 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    play:'M5 3.5v9l7.5-4.5z',
    locate:'M8 1v2.1A5 5 0 0 1 12.9 8H15v1h-2.1A5 5 0 0 1 9 12.9V15H8v-2.1A5 5 0 0 1 3.1 9H1V8h2.1A5 5 0 0 1 8 3.1V1h1zm.5 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z',
    tap:'M7 1.5a1.5 1.5 0 0 1 3 0V7l3.2.9A1.6 1.6 0 0 1 14.4 9.6L13.6 14a1.5 1.5 0 0 1-1.5 1.2H7.4a1.5 1.5 0 0 1-1.2-.6L2.9 10a1.2 1.2 0 0 1 1.8-1.6L7 10.4z',
  };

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
        && U.matchesMovieType(s.format, kind))
      .map(s => {
        const split = U.splitTimes(m.listing.date, s.times, m.clock.ms, m.clock.now);
        return {...s, cinema:ctx.data.byId.get(s.cinemaId), split, next:split.next};
      });
  }
  const distance = (ctx, cinema) => (ctx.state.origin ? S.distanceKm(cinema.coordinates, ctx.state.origin) : Infinity);
  const km = (ctx, cinema) => (ctx.state.origin ? `${distance(ctx, cinema).toFixed(1)} km` : '');
  const seatsWords = ctx => (ctx.state.experience ? S.EXPERIENCES[ctx.state.experience] : '');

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
  function kindLabel(format) {
    const room = U.roomKind(format);
    return h('span', {class:'kind'}, h('span', {class:`kind-dot k-${room.kind}`}), `${room.kind === 'other' ? 'Other room' : U.SEAT_KINDS[room.kind]}${room.threeD ? ' · 3D' : ''}`);
  }
  const roomName = format => { const room = U.roomKind(format); return h('span', {class:'rn'}, [room.name, room.note].filter(Boolean).join(' · ')); };
  // A room's showtimes: earlier ones fold into "N earlier"; started ones are struck through wherever they show.
  function times(ctx, m, offer, key) {
    const {earlier, later, next} = offer.split;
    const open = ctx.ui.expanded.has(key);
    const chip = session => (session.past
      ? h('span', {class:'t past', title:'Already started'}, session.time, h('span', {class:'sr-only'}, ' (started)'))
      : session === next && !m.early ? h('span', {class:'t next'}, h('span', {class:'sr-only'}, 'Next: '), session.time) : h('span', {class:'t'}, session.time));
    return h('div', {class:'times'},
      earlier.length ? h('button', keyed(`fold:${key}`, {type:'button', class:'t fold', 'aria-expanded':String(open), onclick:() => ctx.act.fold(key)}),
        open ? 'Hide earlier' : `${earlier.length} earlier`) : null,
      open ? earlier.map(chip) : null,
      later.map(chip),
      !later.length ? h('span', {class:'t none'}, m.clock.isToday || m.clock.isPast ? 'none later today' : 'none later') : null);
  }
  function nextBlock(ctx, m, session) {
    if (!session) return h('div', {class:'next done'}, h('b', {}, m.clock.isToday || m.clock.isPast ? 'No more today' : 'Nothing later'));
    return h('div', {class:'next'}, h('b', {}, session.time), m.clock.live ? h('small', {}, U.startsIn(session.start, ctx.now)) : null);
  }
  function notice(text, ...actions) { return h('div', {class:'notice', role:'status'}, h('p', {}, text), actions.length ? h('p', {class:'notice-actions'}, actions) : null); }
  const button = (key, text, onclick, cls = 'link-btn') => h('button', keyed(key, {type:'button', class:cls, onclick}), text);

  // The one notice about the day: listings that are not today's, today's sessions all started, or early listings.
  function dayNotice(ctx, m, {allStarted = false, subject = ''} = {}) {
    if (ctx.ui.dayProblem && !m.early) return notice(ctx.ui.dayProblem);
    if (m.early) return notice('Early listings: only movies already on presale. More are usually added on the day.');
    const offer = m.offer && !m.early ? m.offer : null;
    const tomorrow = offer ? button('see-next', `See ${offer.label.toLowerCase()}’s early listings (${plural(offer.movieIds.length, 'movie')})`, () => ctx.act.day('tomorrow'), 'btn small') : null;
    if (m.listing.date !== m.today) return h('div', {class:'notice is-stale', role:'status'}, h('p', {}, U.scheduleNotice(m.listing.date, m.today)), tomorrow ? h('p', {class:'notice-actions'}, tomorrow) : null);
    if (!allStarted) return null;
    const after = m.clock.set ? ` after ${m.clock.label}` : '';
    const text = m.clock.set ? `Nothing${subject} starts${after} today.` : U.scheduleNotice(m.listing.date, m.today, {allStarted:true, subject});
    return notice(text, tomorrow, m.clock.set && m.clock.isToday ? button('back-now', 'Back to now', () => ctx.act.set({at:null}), 'btn small') : null);
  }

  // ---------- controls ----------
  function seatChips(ctx, offers, by) {
    const counts = U.countSeatKinds(offers, by);
    const value = ctx.state.experience;
    const family = U.SEAT_ROOMS[value] || value;
    const unit = count => plural(count, by === 'movieId' ? 'movie' : 'cinema');
    const chip = (choice, label, count, pressed, tier, parts = [label]) => h('button', keyed(`seat:${choice}`, {
      type:'button', class:`chip chip-${tier}`, 'aria-pressed':String(pressed), 'aria-label':`${label}, ${unit(count)}`,
      // Greyed out, not hidden: options that come and go confuse people. The chosen one and Any stay usable.
      disabled:!count && !pressed && choice !== '',
      onclick:() => ctx.act.seats(choice, tier)}),
    KINDS.includes(choice) || choice === 'other' ? h('span', {class:`kind-dot k-${choice}`}) : null, parts, h('small', {}, count));
    const kinds = [['', 'Any'], ...KINDS.map(kind => [kind, U.SEAT_KINDS[kind]])];
    if (counts.other || family === 'other') kinds.push(['other', U.SEAT_KINDS.other]);
    const roomCount = room => new Set(offers.filter(offer => U.matchesMovieType(offer.format, room)).map(offer => offer[by])).size;
    // A chain's room names the chain, then the room; narrow phones show only the chain (the spoken name stays whole).
    const roomParts = room => { const [, chain, name] = S.EXPERIENCES[room].match(/^(.*)( \S+)$/); return [chain, h('span', {class:'chip-room-name'}, name)]; };
    if (!counts.all && !value) return null;
    return h('div', {class:'seats', role:'group', 'aria-labelledby':'seats-label'},
      h('p', {class:'control-label', id:'seats-label'}, 'Seats & screen'),
      h('div', {class:'chips'}, kinds.map(([kind, label]) => chip(kind, label, kind ? counts[kind] || 0 : counts.all || 0, kind === family, 'kind')),
        h('button', keyed('guide', {type:'button', class:'link-btn guide-link', 'aria-controls':'settings-menu', onclick:event => ctx.act.guide(event.currentTarget)}), 'What do these mean?')),
      family === 'big-seats' ? h('div', {class:'chips chain-row', role:'group', 'aria-label':'Big seats by chain'},
        h('span', {class:'control-label'}, 'By chain'),
        CHAIN_ROOMS.map(room => chip(room, S.EXPERIENCES[room], roomCount(room), room === value, 'room', roomParts(room)))) : null);
  }
  function languageSelect(ctx, m) {
    const codes = new Set(m.listing.movies.flatMap(U.movieLanguageCodes));
    const options = [['', 'Any language'], ...[...codes].sort((a, b) => U.languageName(a).localeCompare(U.languageName(b))).map(code => [code, U.languageName(code)])];
    if (m.listing.movies.some(movie => !U.movieLanguageCodes(movie).length)) options.push(['unknown', NO_LANGUAGE]);
    const value = options.some(([code]) => code === ctx.state.language) ? ctx.state.language : '';
    return h('label', {class:'select-wrap'}, h('span', {class:'sr-only'}, 'Spoken language'),
      h('select', keyed('language', {class:'select', value, onchange:event => ctx.act.set({language:event.currentTarget.value})}),
        options.map(([code, label]) => h('option', {value:code}, label))));
  }
  function sortControl(ctx) {
    return h('div', {class:'seg', role:'group', 'aria-label':'Sort cinemas'},
      Object.entries(S.SORTS).map(([sort, label]) => h('button', keyed(`sort:${sort}`, {type:'button', 'aria-pressed':String(ctx.state.sort === sort), onclick:() => ctx.act.sort(sort)}), label)));
  }
  // Nearest needs a starting point: one compact card, with the area chips, your location and the map.
  function wherePrompt(ctx) {
    return h('section', {class:'where', 'aria-labelledby':'where-title'},
      // No second line: the order line under the card already says "soonest first until you pick a starting point".
      h('h3', {id:'where-title'}, 'Nearest from where?'),
      h('div', {class:'chips where-chips'},
        button('locate', [svg('0 0 16 16', ICON.locate), 'Use my location'], () => ctx.act.locate(), 'chip chip-action'),
        button('pick', [svg('0 0 16 16', ICON.tap), 'Tap the map'], () => ctx.act.pick(), 'chip chip-action'),
        S.AREAS.map(area => h('button', keyed(`area:${area.id}`, {type:'button', class:'chip', 'data-area':area.id, onclick:() => ctx.act.area(area.id)}), area.name))),
      ctx.ui.whereStatus ? h('p', {class:'where-status', role:'status'}, ctx.ui.whereStatus) : null);
  }
  function originLine(ctx) {
    const origin = ctx.state.origin;
    return h('p', {class:'origin-line'}, svg('0 0 16 16', ICON.pin),
      h('span', {}, 'From ', h('b', {}, origin.name), origin.kind === 'area' ? ' (area centre)' : '', ' · straight lines'),
      button('change-origin', 'Change', () => ctx.act.clearOrigin()));
  }

  // ---------- rows: the list is the map's legend ----------
  function cinemaRow(ctx, cinema, {dim = false, next = null, body = null, extra = null, changes}) {
    const meta = [cinema.chain, cinema.area, km(ctx, cinema)].filter(Boolean).join(' · ');
    return h('li', {class:`cine${dim ? ' dim' : ''}`, 'data-cinema':cinema.id, style:`--chain:var(--${chainKey(cinema.chain)})`},
      h('span', {class:'badge', 'aria-hidden':'true'}, cinema.number),
      h('div', {class:'cine-head'}, h('h3', {}, link(ctx, cinema.name, changes, {'data-key':`cinema:${cinema.id}`, 'aria-label':`${cinema.name}, pin ${cinema.number}`})),
        h('p', {class:'meta'}, meta)),
      next, body, extra);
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
    const all = offersFor(ctx, m);
    const known = m.listing.screenings.filter(s => ctx.data.byId.has(s.cinemaId));
    // Under one language, movies whose language is not listed come last: reachable, never presented as in it.
    const unlisted = movie => !U.matchesMovieLanguage(movie, ctx.state.language);
    const summaries = U.summarizeMovies(movies, known, m.listing.date, m.cut, ctx.state.experience)
      .sort((a, b) => Number(unlisted(a.movie)) - Number(unlisted(b.movie)));
    const playing = new Set(all.map(offer => offer.cinemaId));
    const upcoming = summaries.some(item => item.next);
    const seats = seatsWords(ctx);
    const nothingLeft = summaries.length > 0 && !upcoming && !m.early && m.clock.isToday;
    const title = m.early ? ['On presale for ', h('em', {}, longDate(m.listing.date))]
      : m.clock.isPast ? [h('em', {}, U.listingsName(m.listing.date, m.today))]
        : nothingLeft ? ['Nothing left ', h('em', {}, m.clock.set ? `after ${m.clock.label}` : 'today')] : ['What’s on ', h('em', {}, `from ${m.clock.label}`)];
    head.push(
      h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, title),
      h('p', {class:'sub'}, summaries.length
        ? `${plural(summaries.length, 'movie')} ${nothingLeft ? 'were listed ' : ''}at ${playing.size} of ${ctx.data.cinemas.length} cinemas${seats ? ` · ${seats}` : ''}.${nothingLeft ? '' : ' Pick one to light up where it plays.'}`
        : `No movies match these filters. Try Any in Seats & screen, or Any language.`),
      dayNotice(ctx, m, {allStarted:summaries.length > 0 && !upcoming}));
    const shown = new Set(movies.map(movie => movie.id));
    const controls = h('div', {class:'controls'}, seatChips(ctx, known.filter(s => shown.has(s.movieId)), 'movieId'), languageSelect(ctx, m));
    return [...head, movieRail(ctx, m, summaries), controls, h('h2', {class:'eyebrow'}, 'Cinemas by area'), islandRows(ctx, m, all, playing)];
  }
  // The movie rail: each movie's next start over its trailer still, its cinemas, lowest price and language.
  function movieRail(ctx, m, summaries) {
    return h('ul', {class:'rail', 'aria-label':m.early ? 'Movies on presale' : 'Movies'}, summaries.map(({movie, venues, lowest, next}) => {
      const codes = U.movieLanguageCodes(movie);
      const when = next ? h('span', {class:'when-chip'}, next.time, m.early ? h('small', {}, 'first show') : m.clock.live ? h('small', {}, U.startsIn(next.start, ctx.now)) : null)
        : h('span', {class:'when-chip done'}, 'No more today');
      return h('li', {}, link(ctx, [
        h('span', {class:'poster'}, still(ctx, movie), when),
        h('span', {class:'card-title'}, movie.title),
        h('span', {class:'card-meta'}, `${plural(venues, 'cinema')}${lowest !== null ? ` · from ${U.shortRupiah(lowest)}` : ''}`),
        h('span', {class:`lang${codes.length ? '' : ' unlisted'}`}, codes.length ? codes.map(U.languageName).join(', ') : NO_LANGUAGE),
      ], {movie:movie.id, cinema:''}, {class:'movie-card', 'data-key':`movie:${movie.id}`}));
    }));
  }
  // Every cinema by area, numbered like its pin: the next start, then up to three movies coming up there.
  function islandRows(ctx, m, all, playing) {
    const list = h('ol', {class:'rows', id:'cinema-rows', 'aria-label':'Cinemas by area'});
    const titleOf = id => m.listing.movies.find(movie => movie.id === id)?.title || '';
    for (const [area, cinemas] of areaGroups(ctx.data.cinemas)) {
      list.children.push(h('li', {class:'area-head', 'aria-hidden':'true'}, area));
      for (const cinema of cinemas) {
        const sessions = U.cinemaSessions(all, cinema.id, m.listing.date, m.clock.ms, m.clock.now);
        const lines = [];
        for (const session of sessions) {
          if (!lines.some(line => line.screening.movieId === session.screening.movieId)) lines.push(session);
          if (lines.length === 3) break;
        }
        list.children.push(cinemaRow(ctx, cinema, {dim:!playing.has(cinema.id), changes:{cinema:cinema.id, movie:''},
          next:playing.has(cinema.id) ? nextBlock(ctx, m, sessions[0]) : h('div', {class:'next done'}, h('b', {}, 'Nothing listed')),
          body:lines.length ? h('ul', {class:'upnext'}, lines.map(({time, screening}) => h('li', {}, h('b', {}, time),
            h('span', {}, `${titleOf(screening.movieId)} · ${U.SEAT_KINDS[U.roomKind(screening.format).kind]}`)))) : null}));
      }
    }
    return list;
  }
  // Without the schedule the island still lists every cinema, with its Google Maps place and source listing.
  function renderNoListings(ctx, head) {
    const list = h('ol', {class:'rows', id:'cinema-rows', 'aria-label':'Cinemas by area'});
    for (const [area, cinemas] of areaGroups(ctx.data.cinemas)) {
      list.children.push(h('li', {class:'area-head', 'aria-hidden':'true'}, area));
      cinemas.forEach(cinema => list.children.push(cinemaRow(ctx, cinema, {changes:{cinema:cinema.id, movie:''}})));
    }
    return [...head, h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, 'Bali’s cinemas'),
      notice('Movie listings could not load. ', external('Browse current Bali schedules ↗', 'https://jadwalnonton.com/bioskop/di-bali/'),
        button('retry-listings', 'Try again', () => ctx.act.reload(), 'btn small')),
      h('h2', {class:'eyebrow'}, 'Cinemas by area'), list];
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
      h('span', {class:'play'}, svg('0 0 16 16', ICON.play), 'Trailer'));
  }

  // ---------- a movie: where it plays, in Soonest, Cheapest or Nearest order ----------
  function renderMovie(ctx, m) {
    const movie = m.movie;
    const languageKeeps = U.languageFilterKeeps(movie, ctx.state.language);
    const everything = offersFor(ctx, m, {movie:movie.id, kind:''});
    const offers = languageKeeps ? everything.filter(offer => U.matchesMovieType(offer.format, ctx.state.experience)) : [];
    // Nearest stays chosen (and in the link) while there is no starting point; the cinemas come soonest first until then.
    const waiting = ctx.state.sort === 'distance' && !ctx.state.origin;
    const sort = waiting ? 'time' : ctx.state.sort;
    const groups = U.groupOffersByCinema(offers, sort, cinema => distance(ctx, cinema));
    const prices = offers.map(offer => offer.price).filter(Number.isFinite);
    const low = prices.length ? Math.min(...prices) : null, high = prices.length ? Math.max(...prices) : null;
    const soonest = groups.filter(group => group.next !== null).sort((a, b) => a.next - b.next)[0];
    const soonestSession = soonest?.offers.map(offer => offer.next).filter(Boolean).sort((a, b) => a.start - b.start)[0];
    const allStarted = groups.length > 0 && !soonest && !m.early;
    // A word joiner keeps a price range on one line ("Rp30.000–Rp150.000" never breaks at the dash).
    const range = low === null ? '—' : `${U.rupiah(low)}${high !== low ? `–⁠${U.rupiah(high)}` : ''}`;
    const order = waiting ? 'soonest first until you pick a starting point'
      : sort === 'distance' ? `nearest first, straight line from ${ctx.state.origin.kind === 'area' ? `the centre of ${ctx.state.origin.name}` : 'your starting point'}`
        : sort === 'price' ? 'cheapest first' : 'soonest first';
    const list = movieRows(ctx, m, movie, groups, {low, high});
    const listed = new Set((ctx.state.experience ? offers : everything).map(offer => offer.cinemaId));
    const missing = ctx.data.cinemas.filter(cinema => !listed.has(cinema.id));
    const playing = ctx.ui.trailer === movie.id;
    return [
      // The way back comes first and looks like a button (owner, 18 Dec 2026: a line of text was missed).
      h('nav', {class:'view-nav', 'aria-label':'Back'}, link(ctx, '← All movies', {movie:'', cinema:''}, {class:'back', 'data-key':'back'})),
      h('div', {class:`movie-head${playing || !TRAILER_ID.test(movie.trailerYouTubeId || '') ? ' no-still' : ''}`}, playing ? null : trailer(ctx, movie),
        h('div', {}, h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, movie.title),
          h('p', {class:'lang-line'}, languageLine(ctx, movie), movie.url ? [h('span', {'aria-hidden':'true'}, ' · '),
            external('JadwalNonton listing ↗', `${movie.url.replace(/\/$/, '')}/di-bali/`)] : null))),
      playing ? trailer(ctx, movie) : null,
      h('dl', {class:'stats'},
        h('div', {}, h('dt', {}, 'cinemas'), h('dd', {}, `${groups.length}/${ctx.data.cinemas.length}`)),
        h('div', {}, h('dt', {}, 'listed prices'), h('dd', {class:'range'}, range)),
        h('div', {}, h('dt', {}, soonestSession ? `next · ${soonest.cinema.name.replace(/^Cinépolis /, '')}` : 'next'), h('dd', {}, soonestSession ? soonestSession.time : '—'))),
      h('div', {class:'controls'}, seatChips(ctx, languageKeeps ? everything : [], 'cinemaId'),
        h('div', {class:'row-2'}, sortControl(ctx), languageSelect(ctx, m))),
      waiting ? wherePrompt(ctx) : ctx.state.origin ? originLine(ctx) : null,
      dayNotice(ctx, m, {allStarted, subject:' for this movie'}),
      groups.length ? h('p', {class:'order'}, `${plural(groups.length, 'cinema')} · ${order}${ctx.state.experience ? ` · ${seatsWords(ctx)}` : ''}`) : null,
      groups.length ? list : excluded(ctx, movie, languageKeeps, everything.length),
      missing.length && groups.length ? h('p', {class:'not-here'}, `Not listed at ${missing.map(cinema => cinema.name).join(', ')}. `,
        ctx.state.experience ? `No listing in ${seatsWords(ctx)} in the saved schedule; the movie may play in other rooms.`
          : m.early ? 'No early listing yet; more movies are usually added on the day.' : 'Not in the saved schedule, which doesn’t always mean it isn’t showing.') : null,
    ];
  }
  // A movie's cinemas as rows: the next start, then each room (kind, room name, price, times), cheapest first.
  function movieRows(ctx, m, movie, groups, {low, high}) {
    const list = h('ol', {class:'rows', id:'comparison-rows', 'aria-label':`Cinemas showing ${movie.title}`});
    for (const group of groups) {
      const first = group.offers.map(offer => offer.next).filter(Boolean).sort((a, b) => a.start - b.start)[0];
      list.children.push(cinemaRow(ctx, group.cinema, {changes:{cinema:group.cinema.id}, next:nextBlock(ctx, m, first),
        body:h('div', {class:'rooms'}, group.offers.map(offer => {
          const key = `${group.cinema.id}|${offer.format}`;
          return h('div', {class:'room'}, h('p', {class:'room-line'}, kindLabel(offer.format), roomName(offer.format),
            h('span', {class:'price'}, Number.isFinite(offer.price) ? U.rupiah(offer.price) : 'Price not listed',
              offer.price === low && high !== low ? h('span', {class:'lowest'}, 'Lowest listed') : null)),
          times(ctx, m, offer, key));
        }))}));
    }
    return list;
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
    const accuracy = {mall:'The pin marks the mall that hosts the cinema.', approximate:'Approximate pin · Google Maps shows the cinema itself.'}[cinema.accuracy];
    const from = ctx.state.origin ? ` · ${km(ctx, cinema)} from ${ctx.state.origin.kind === 'area' ? ctx.state.origin.name : 'your starting point'}` : '';
    const view = [
      h('nav', {class:'view-nav', 'aria-label':'Back'}, m.movie ? link(ctx, `← ${m.movie.title}`, {cinema:''}, {class:'back', 'data-key':'back'})
        : link(ctx, '← All cinemas', {cinema:'', movie:''}, {class:'back', 'data-key':'back'})),
      h('div', {class:'place-head', style:`--chain:var(--${chainKey(cinema.chain)})`}, h('span', {class:'badge', 'aria-hidden':'true'}, cinema.number),
        h('div', {}, h('h2', {class:'headline', id:'view-title', tabindex:'-1'}, cinema.name),
          h('p', {class:'address'}, `${cinema.chain} · ${cinema.area}${from}`), h('p', {class:'address'}, cinema.address),
          accuracy ? h('p', {class:'address'}, accuracy) : null)),
      h('div', {class:'actions-row'},
        h('a', {class:'btn primary', href:placeUrl(cinema), target:'_blank', rel:'noopener'}, svg('0 0 16 16', ICON.pin), 'Google Maps'),
        h('a', {class:'btn', href:cinema.scheduleUrl, target:'_blank', rel:'noopener'}, glueArrow('Check listing ↗'))),
    ];
    if (!m.listing) return [...view, notice('Movie listings could not load. Check listing ↗ has this cinema’s movies and prices.')];
    const here = offersFor(ctx, m, {cinema:cinema.id});
    const films = new Map();
    here.forEach(offer => films.set(offer.movieId, [...(films.get(offer.movieId) || []), offer]));
    const firstStart = id => Math.min(...films.get(id).map(offer => offer.next?.start ?? Infinity));
    const order = [...films.keys()].sort((a, b) => (a === ctx.state.movie ? -1 : b === ctx.state.movie ? 1 : 0) || firstStart(a) - firstStart(b));
    const dayName = m.early ? longDate(m.listing.date) : /\d/.test(U.dayLabel(m.listing.date, m.today)) ? `Saved listings · ${shortDate(m.listing.date)}`
      : `${U.dayLabel(m.listing.date, m.today)} · ${shortDate(m.listing.date)}`;
    view.push(h('h3', {class:'eyebrow'}, `${dayName}${m.clock.live || m.clock.set ? ` · from ${m.clock.label}` : ''}`));
    const filters = [seatsWords(ctx), ctx.state.language ? (ctx.state.language === 'unknown' ? NO_LANGUAGE.toLowerCase() : U.languageName(ctx.state.language)) : ''].filter(Boolean);
    if (filters.length) view.push(h('p', {class:'filter-line'}, `Showing ${filters.join(' · ')} only. `, button('clear-filters', 'Show everything', () => ctx.act.set({experience:'', language:''}))));
    view.push(dayNotice(ctx, m, {allStarted:here.length > 0 && here.every(offer => !offer.next)}));
    if (!order.length) return [...view, notice(filters.length ? 'Nothing listed here with these filters.' : 'No movies in the saved listings for this cinema.')];
    view.push(timeline(ctx, m, cinema, order, films));
    for (const id of order) {
      const film = m.listing.movies.find(movie => movie.id === id);
      const rooms = [...films.get(id)].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
      view.push(h('section', {class:'film-block'},
        h('h3', {}, link(ctx, film.title, {movie:id, cinema:''}, {'data-key':`film:${id}`})),
        h('p', {class:'lang-line'}, languageLine(ctx, film, {linked:false})),
        h('div', {class:'rooms'}, rooms.map(offer => h('div', {class:'room'},
          h('p', {class:'room-line'}, kindLabel(offer.format), roomName(offer.format), h('span', {class:'price'}, Number.isFinite(offer.price) ? U.rupiah(offer.price) : 'Price not listed')),
          times(ctx, m, offer, `${cinema.id}|${id}|${offer.format}`))))));
    }
    return view;
  }
  // Today at a glance: one track per movie and room, a tick at each start, a coral line at the clock.
  function timeline(ctx, m, cinema, order, films) {
    const start = 600, end = 24 * 60;
    const at = minutes => `${(((Math.min(end, Math.max(start, minutes)) - start) / (end - start)) * 100).toFixed(2)}%`;
    const toMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const rows = order.flatMap(id => films.get(id).map(offer => {
      const room = U.roomKind(offer.format);
      const ticks = [...offer.split.earlier, ...offer.split.later].map(session => h('i', {class:session.past ? 'past' : '', style:`left:${at(toMinutes(session.time))}`}));
      return h('div', {class:'tl-row'}, h('p', {class:'tl-label'}, h('b', {}, m.listing.movies.find(movie => movie.id === id)?.title),
        h('span', {class:`kind-dot k-${room.kind}`}), h('span', {class:'rn'}, room.name)),
      h('div', {class:'tl-track', style:`--kind:var(--k-${room.kind})`}, ticks,
        m.clock.isToday || m.clock.set ? h('span', {class:'tl-now', style:`left:${at(m.clock.minutes)}`}) : null));
    }));
    return h('div', {class:'timeline', role:'img', 'aria-label':`Showtimes at ${cinema.name} between 10:00 and midnight; each movie's times are listed below`},
      h('div', {class:'tl-axis', 'aria-hidden':'true'}, [10, 12, 14, 16, 18, 20, 22].map(hour => h('span', {style:`left:${at(hour * 60)}`}, hour))), rows);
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
    return h('div', {}, m.cinema ? renderCinema(ctx, m) : m.movie ? renderMovie(ctx, m) : renderHome(ctx, m)).children;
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
    const refreshed = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Asia/Makassar'}).format(new Date(m.listing.refreshedAt));
    const checked = m.early ? `early listings from ${plural(new Set(m.listing.screenings.map(s => s.cinemaId)).size, 'cinema')}` : `${(m.listing.sources || []).length} cinema schedules checked`;
    return [
      h('p', {}, `${m.early ? 'Presale listings' : 'Listings'} for ${longDate(m.listing.date)} · Source: JadwalNonton · ${checked} · refreshed ${refreshed} WITA.`),
      h('p', {}, 'Times and prices are what the cinemas publish, not live seat availability. A listed price can follow the first showtime, so the final price may differ. Distances are straight lines.'),
    ];
  }
  // The thin bar under the porthole: what you are looking at.
  function contextLine(ctx) {
    const m = model(ctx);
    const what = m.cinema ? m.cinema.name : m.movie ? m.movie.title : m.early ? 'On presale' : 'All movies';
    const when = m.clock ? (m.early ? longDate(m.listing.date) : `from ${m.clock.label}`) : '';
    return {what, detail:[when, m.movie && !m.cinema ? S.SORTS[ctx.state.sort] : ''].filter(Boolean).join(' · ')};
  }

  // ---------- the map's pins: each says what you can see there next ----------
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
        : wide ? (title.length > 14 ? `${title.slice(0, 13)}…` : title) : '';
      const label = `${cinema.number}, ${cinema.name}${first ? `: ${m.movie ? m.movie.title : title} next at ${first.time}` : mine.length ? ': no more shows today' : m.movie ? `: not showing ${m.movie.title}` : ''}`;
      pins.set(cinema.id, {on:mine.length > 0, done:mine.length > 0 && !first, time:first?.time || '', start:first?.start ?? Infinity, sub, label,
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

  const api = {h, model, renderView, renderFailure, renderFooter, pageTitle, contextLine, pinModel, cameraIds, placeUrl, NO_LANGUAGE, LANGUAGE_SOURCES};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CinemaViews = api;
})(typeof window !== 'undefined' ? window : globalThis);
