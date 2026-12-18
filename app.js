'use strict';
(() => {
  const search = document.getElementById('search');
  const list = document.getElementById('cinema-list');
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const notice = document.getElementById('map-notice');
  const home = document.getElementById('show-all');
  const choosePoint = document.getElementById('choose-point');
  const clearPoint = document.getElementById('clear-point');
  const useLocation = document.getElementById('use-location');
  const pointStatus = document.getElementById('point-status');
  const pointHint = document.getElementById('point-hint');
  const app = document.querySelector('.app');
  const movieSelect = document.getElementById('movie-select');
  const movieLanguage = document.getElementById('movie-language');
  const movieLanguageInfo = document.getElementById('movie-language-info');
  const languageName = window.CinemaShowtimes.languageName;
  // Seats & screen is ONE choice (the `experience` link parameter) with ONE control: the chips above the results.
  // Only setMovieExperience writes it. Each name reads inside a sentence ("No listings in big seats").
  const EXPERIENCES = {'':'any seats or screen', 'big-seats':'big seats', imax:'big-screen rooms', regular:'regular seats', other:'other rooms',
    premiere:'XXI Premiere', vip:'Cinépolis VIP', executive:'Denpasar Cineplex Executive'};
  let experience = '';
  const movieExperience = () => experience;
  const experienceName = () => EXPERIENCES[experience];
  function setMovieExperience(value) {
    if (value==='deluxe') value='regular'; // Preserve older shared links after grouping standard seating.
    if (value === 'premium') value = 'big-seats'; // The old Premiere/VIP/IMAX mix: its links now open Big seats.
    experience = Object.hasOwn(EXPERIENCES, value) ? value : '';
  }
  const priceSort = document.getElementById('price-sort');
  // Column headers sort the table: the same state as the Sort select, never a second copy of it.
  const seatChips = document.getElementById('seat-chips');
  const seatChipList = document.getElementById('seat-chip-list');
  const seatRoomList = document.getElementById('seat-room-list');
  const seatRoomLabel = document.getElementById('seat-room-label');
  const sortHeads = [...document.querySelectorAll('.sort-head')];
  const comparisonReset = document.getElementById('comparison-reset');
  const movieDataStatus = document.getElementById('movie-data-status');
  const comparisonRows = document.getElementById('comparison-rows');
  const movieSource = document.getElementById('movie-source');
  const movieTrailer = document.getElementById('movie-trailer');
  const trailerPlayer = document.getElementById('trailer-player');
  const comparisonHeading = document.querySelector('.comparison-heading');
  let trailerKey = '';
  let showtimes = null, comparing = false;
  // Compare shows `listing`: today's snapshot, or the next day's early listings, which are
  // downloaded only when someone asks for them. The map, popup and alerts always use `showtimes`.
  let listing = null, compareDay = 'today', nextListing = null;
  const colors = {XXI:'#9a6c19', 'Cinépolis':'#235aa7', Independent:'#a3405b'};
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cinemas = [], selected = null, map = null, ready = false;
  let mapLibraryDone = false, mapStarted = false;
  let origin = null, originMarker = null, choosing = false;
  // The area whose centre is the starting point, when one of the Nearest hint's area buttons set it.
  let originArea = '';
  // Set when Compare's Nearest hint sends someone to the map: placing the point, Cancel or Escape takes them back.
  let returnToCompare = false;
  let hovered = null, focused = null, labelPopup = null;
  let labelAnchor;
  let labelExitTimer = null;
  try {
    const saved = JSON.parse(localStorage.getItem('bali-cinema-starting-point'));
    if (Array.isArray(saved) && saved.length === 2 && saved.every(Number.isFinite) && Math.abs(saved[0]) <= 180 && Math.abs(saved[1]) <= 90) origin = saved;
    if (origin) originArea = (localStorage.getItem('bali-cinema-starting-area') || '').slice(0, 40);
  } catch {}
  const pins = new Map();
  const rows = new Map();
  const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const rupiah = price => `Rp${new Intl.NumberFormat('id-ID').format(price)}`;
  const requestedMovie = new URL(window.location.href).searchParams.get('movie');
  const requestedExperience = new URL(window.location.href).searchParams.get('experience');
  const requestedSort = new URL(window.location.href).searchParams.get('sort');
  const languageParam = new URL(window.location.href).searchParams.get('language');
  const LANGUAGE_PARAM = /^(?:[a-z]{2,3}|unknown)$/, SORTS = ['price', 'time', 'distance', 'name'];
  const requestedLanguage = LANGUAGE_PARAM.test(languageParam || '') ? languageParam : '';
  let requestedDay = new URL(window.location.href).searchParams.get('day') === 'tomorrow' ? 'tomorrow' : '';
  const {nextShowtime, roomKind, SEAT_KINDS, SEAT_ROOMS, countSeatKinds, matchesMovieType, movieLanguageCodes, matchesMovieLanguage, languageFilterKeeps, cinemaFilms, dayLabel, nextDayInfo, isNextListing, scheduleNotice} = window.CinemaShowtimes;
  // A movie whose spoken language no source reports yet: said the same way in the filter, the results and the overview.
  const NO_LANGUAGE = 'Language not listed';
  const NO_POINT = 'Set a starting point to sort cinemas by distance.';
  if (requestedExperience) setMovieExperience(requestedExperience);
  if (SORTS.includes(requestedSort)) priceSort.value = requestedSort;
  if ([...movieLanguage.options].some(option=>option.value===requestedLanguage)) movieLanguage.value = requestedLanguage;

  // `push` adds a history entry, so Back returns here: the view switch, a picked movie, Show on map.
  // Filters, sort and chips only replace the address.
  function setView(value, push = false) {
    comparing = value === 'movies';
    updateTrailer(listing?.movies.find(movie => movie.id === movieSelect.value));
    if (comparing) { returnToCompare = false; setChoosing(false); window.clearTimeout(labelExitTimer); hovered = null; focused = null; if (labelPopup) labelPopup.remove(); }
    app.classList.toggle('is-comparing', comparing);
    document.getElementById('view-map').setAttribute('aria-pressed', String(!comparing));
    document.getElementById('view-movies').setAttribute('aria-pressed', String(comparing));
    document.getElementById('movie-finder').hidden = !comparing;
    document.getElementById('comparison').hidden = !comparing;
    document.getElementById('map-view').hidden = comparing;
    updateMovieUrl(push);
    requestMap();
    if (!comparing && map) requestAnimationFrame(() => { map.resize(); renderMapLabel(); });
  }
  function updateMovieUrl(push = false) {
    const url = new URL(window.location.href);
    if (comparing && movieSelect.value) url.searchParams.set('movie', movieSelect.value);
    else url.searchParams.delete('movie');
    if (comparing && movieExperience()) url.searchParams.set('experience', movieExperience());
    else url.searchParams.delete('experience');
    if (comparing && priceSort.value !== 'price') url.searchParams.set('sort', priceSort.value);
    else url.searchParams.delete('sort');
    if (comparing && movieLanguage.value) url.searchParams.set('language', movieLanguage.value);
    else url.searchParams.delete('language');
    if (comparing && compareDay === 'tomorrow') url.searchParams.set('day', 'tomorrow');
    else url.searchParams.delete('day');
    // The entry remembers its view: Compare with nothing picked has the same address as the map.
    const state = {view: comparing ? 'movies' : 'map'};
    const same = url.href === window.location.href && window.history.state?.view === state.view;
    if (push && !same) window.history.pushState(state, '', url);
    else window.history.replaceState(state, '', url);
  }
  // Back and Forward: the entry's address and view say what to show. Nothing is pushed while restoring.
  async function restoreFromHistory(state) {
    const params = new URL(window.location.href).searchParams;
    const linked = ['movie', 'experience', 'sort', 'language', 'day'].some(name => params.has(name));
    const view = state?.view === 'map' || state?.view === 'movies' ? state.view : linked ? 'movies' : 'map';
    const sort = params.get('sort'), language = params.get('language') || '';
    setMovieExperience(params.get('experience') || '');
    priceSort.value = SORTS.includes(sort) ? sort : 'price';
    if (showtimes) {
      const ticket = ++dayTicket;
      const shown = await resolveDay(params.get('day') === 'tomorrow' ? 'tomorrow' : 'today');
      if (ticket !== dayTicket) return;
      showDay(shown.day, shown.problem, params.get('movie') || '', LANGUAGE_PARAM.test(language) ? language : '');
      renderComparison();
    }
    setView(view);
  }
  function movieOffers() {
    return (listing?.screenings || []).filter(s => s.movieId === movieSelect.value);
  }
  function updateLanguageChoices(preferred) {
    const codes = new Set(listing.movies.flatMap(movieLanguageCodes));
    movieLanguage.replaceChildren(new Option('Any language', ''));
    [...codes].sort((a,b)=>languageName(a).localeCompare(languageName(b)))
      .forEach(code=>movieLanguage.add(new Option(languageName(code), code)));
    if (listing.movies.some(movie=>!movieLanguageCodes(movie).length)) movieLanguage.add(new Option(NO_LANGUAGE, 'unknown'));
    movieLanguage.value = [...movieLanguage.options].some(option=>option.value===preferred) ? preferred : '';
    movieLanguage.disabled = false;
  }
  function updateMovieChoices(preferred = movieSelect.value) {
    const matchingIds = new Set(listing.screenings.filter(s => matchesMovieType(s.format, movieExperience())).map(s => s.movieId));
    const matches = movie => matchingIds.has(movie.id) && languageFilterKeeps(movie, movieLanguage.value);
    // Under one language, movies whose language is not listed yet come last, in their own group: reachable, never presented as in that language.
    const notListed = movie => !matchesMovieLanguage(movie, movieLanguage.value);
    const movies = listing.movies.filter(matches);
    // A filter never drops the picked movie: it stays chosen and the results explain what the filter excludes.
    const kept = listing.movies.find(movie => movie.id === preferred && !matches(movie));
    movieSelect.replaceChildren(new Option(movies.length ? 'Choose a movie…' : 'No matching movies', ''));
    const choices = listing.movies.filter(movie => matches(movie) || movie === kept)
      .map(movie => new Option(movie === kept ? `${movie.title} (not in these filters)` : movie.title, movie.id));
    const later = listing.movies.filter(movie => matches(movie) && notListed(movie)).map(movie => movie.id);
    choices.filter(option => !later.includes(option.value)).forEach(option => movieSelect.add(option));
    if (later.length) {
      const group = document.createElement('optgroup'); group.label = `${NO_LANGUAGE} yet`;
      choices.filter(option => later.includes(option.value)).forEach(option => group.append(option));
      movieSelect.add(group);
    }
    movieSelect.value = movies.some(movie=>movie.id===preferred) || kept ? preferred : '';
    movieSelect.disabled = !movies.length && !kept;
    const dateText = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', timeZone:'Asia/Makassar'}).format(new Date(`${listing.date}T12:00:00+08:00`));
    // The picker is narrowed by the chips in the results, so its count names that choice: "1 movie in big seats".
    const seats = movieExperience() ? ` in ${experienceName()}` : '';
    movieDataStatus.textContent = `${movies.length} ${movies.length === 1 ? 'movie' : 'movies'}${seats}${compareDay === 'tomorrow' ? ' on presale' : ' · listings'} for ${dateText}`;
  }
  // One line under Sort: the spoken language (linked to whoever reports it) and the movie's source listing.
  function renderMovieLanguage(movie) {
    document.getElementById('movie-meta').hidden = !movie;
    movieLanguageInfo.replaceChildren();
    if (!movie) return;
    const codes = movieLanguageCodes(movie);
    const filtered = movieLanguage.value && movieLanguage.value !== 'unknown' ? languageName(movieLanguage.value) : '';
    if (!codes.length) { movieLanguageInfo.textContent = filtered ? `${NO_LANGUAGE} · may not be in ${filtered}` : NO_LANGUAGE; return; }
    const label = codes.map(languageName).join(', ');
    movieLanguageInfo.append(document.createTextNode('Language: '));
    try {
      const url = new URL(movie.languageInfo?.sourceUrl);
      if (codes.length && url.protocol === 'https:' && ['lsf.go.id','jadwalnonton.com','www.jadwalnonton.com','cmc-pictures.com','www.cgv.id','www.wikidata.org','en.wikipedia.org','id.wikipedia.org'].includes(url.hostname)) {
        const source = document.createElement('a'); source.href = url.href;
        source.textContent = `${label} ↗`; source.target = '_blank'; source.rel = 'noopener';
        source.title = `Language reported by ${movie.languageInfo.sourceName}`;
        movieLanguageInfo.append(source); return;
      }
    } catch {}
    movieLanguageInfo.append(document.createTextNode(label));
  }
  function updateTrailer(movie) {
    const videoId = comparing && /^[A-Za-z0-9_-]{11}$/.test(movie?.trailerYouTubeId || '') ? movie.trailerYouTubeId : '';
    const key = videoId ? `${movie.id}:${videoId}` : '';
    if (key === trailerKey) return;
    trailerKey = key;
    trailerPlayer.replaceChildren();
    movieTrailer.hidden = !videoId;
    comparisonHeading.classList.toggle('has-trailer', Boolean(videoId));
    if (!videoId) return;
    // A poster stands in for YouTube's player (0.3–1.2 MB of scripts) until someone presses play.
    const start = document.createElement('button');
    start.type = 'button'; start.className = 'trailer-start';
    start.setAttribute('aria-label', `Play trailer: ${movie.title}`);
    const poster = document.createElement('img');
    poster.src = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    poster.alt = ''; poster.width = 480; poster.height = 360; poster.decoding = 'async';
    const label = document.createElement('span'); label.className = 'trailer-label'; label.textContent = 'Play trailer';
    start.append(poster, label);
    start.addEventListener('click', () => {
      const iframe = document.createElement('iframe');
      // autoplay=1: the press on the poster is the press on play (the frame is allowed to autoplay).
      iframe.src = `https://www.youtube.com/embed/${videoId}?rel=0&autoplay=1`;
      iframe.title = `${movie.title} trailer`;
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      start.replaceWith(iframe);
      iframe.focus();
    }, {once:true});
    trailerPlayer.append(start);
  }
  // Nearest to me stays chosen, and in the address, while there is no starting point: the results are
  // ordered soonest first until one is set, and one line under Sort offers the ways to set it.
  function effectiveSort() {
    return priceSort.value === 'distance' && !origin ? 'time' : priceSort.value;
  }
  function renderSortChoice() {
    const waiting = priceSort.value === 'distance' && !origin;
    document.getElementById('sort-hint').hidden = !waiting;
    if (!waiting) document.getElementById('sort-hint-status').textContent = '';
    document.getElementById('time-sort-note').hidden = effectiveSort() !== 'time';
    renderSortHeads();
  }
  const SORT_NAMES = {name:'cinema name, A to Z', price:'lowest price first', time:'soonest showtime first'};
  function renderSortHeads() {
    for (const head of sortHeads) {
      const active = head.dataset.sort === priceSort.value;
      if (active) head.parentElement.setAttribute('aria-sort', 'ascending'); else head.parentElement.removeAttribute('aria-sort');
      head.title = `${active ? 'Sorted' : 'Sort'}: ${SORT_NAMES[head.dataset.sort]}`;
    }
  }
  // One chip per kind of room, with how many cinemas (or, before a movie is picked, movies) list it.
  // Kinds no listing has are shown disabled, so "no big seats" is visible rather than missing.
  // A kind's chips: broad kinds first; once Big seats is picked, each chain's big-seat room as a second row.
  // A count is the cinemas listing it (before a movie is picked, the movies), as in the summary line.
  // A chain room chip names the chain, then the room ("XXI" + " Premiere"); narrow phones show only the chain,
  // under the row's label "Big seats by chain". The spoken name is always the whole one.
  function chipText(label, tier) {
    const [, chain, room] = tier === 'room' ? label.match(/^(.*)( \S+)$/) || [] : [];
    if (!room) return [label];
    const roomName = document.createElement('span'); roomName.className = 'seat-chip-room-name'; roomName.textContent = room;
    return [chain, roomName];
  }
  function renderSeatChips(offers, by) {
    const counts = countSeatKinds(offers, by);
    const value = movieExperience();
    const family = SEAT_ROOMS[value] || value; // XXI Premiere is one of the Big seats rooms
    const unit = by === 'movieId' ? movieCount : cinemaCount;
    const focusedValue = seatChips.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    const chip = (choice, label, total, pressed, tier) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = `seat-chip seat-chip-${tier}`;
      button.dataset.value = choice; button.dataset.tier = tier;
      button.setAttribute('aria-pressed', String(pressed));
      // Greyed out, not hidden: options that come and go confuse people. The chosen one and Any (the way back)
      // always stay usable.
      button.disabled = !total && !pressed && choice !== '';
      button.setAttribute('aria-label', `${label}, ${unit(total)}`);
      const number = document.createElement('span'); number.className = 'seat-chip-count'; number.textContent = total;
      button.append(...chipText(label, tier), number);
      return button;
    };
    const kinds = [['', 'Any'], ...Object.entries(SEAT_KINDS).filter(([kind]) => kind !== 'other' || counts.other || family === 'other')];
    seatChipList.replaceChildren(...kinds.map(([kind, label]) => chip(kind, label, kind ? counts[kind] || 0 : counts.all || 0, kind === family, 'kind')));
    const rooms = family === 'big-seats' ? Object.keys(SEAT_ROOMS).filter(room => SEAT_ROOMS[room] === 'big-seats') : [];
    const roomCount = room => new Set(offers.filter(offer => matchesMovieType(offer.format, room)).map(offer => offer[by])).size;
    seatRoomList.replaceChildren(seatRoomLabel, ...rooms.map(room => chip(room, EXPERIENCES[room], roomCount(room), room === value, 'room')));
    seatRoomList.hidden = !rooms.length;
    seatChips.hidden = !counts.all && !value; // the only Seats & screen control: never hidden while a choice is set
    if (focusedValue) seatChips.querySelector(`[data-value="${focusedValue}"]`)?.focus();
    else if (focusedValue === '') seatChipList.querySelector('[data-value=""]')?.focus();
  }
  // Compare results: one block per cinema, an overview of today's films before one is picked,
  // and a plain notice once every session of the day has started.
  const {groupOffersByCinema, summarizeMovies} = window.CinemaShowtimes;
  const comparisonTable = document.querySelector('.comparison-table');
  const comparisonNote = document.querySelector('.comparison-note');
  const comparisonSummary = document.getElementById('comparison-summary');
  const nightNotice = document.createElement('div');
  nightNotice.className = 'night-notice'; nightNotice.hidden = true;
  const nightText = document.createElement('p');
  const showPast = document.createElement('button'); showPast.type = 'button'; showPast.className = 'show-past';
  showPast.setAttribute('aria-controls', 'comparison-rows');
  const seeNextDay = document.createElement('button'); seeNextDay.type = 'button'; seeNextDay.className = 'show-past';
  seeNextDay.setAttribute('aria-controls', 'comparison');
  nightNotice.append(nightText, showPast, seeNextDay);
  const filmOverview = document.createElement('ul');
  filmOverview.className = 'film-overview'; filmOverview.hidden = true; filmOverview.setAttribute('aria-label', 'Today’s films');
  document.getElementById('comparison-results').before(nightNotice, filmOverview);
  let pastShownFor = '';
  showPast.addEventListener('click', () => {
    pastShownFor = pastShownFor === movieSelect.value ? '' : movieSelect.value;
    renderComparison(); showPast.focus();
  });
  const baliToday = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Makassar', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  // The schedule refreshes at 07:17 and 13:17 WITA, so after midnight the saved day is yesterday.
  const scheduleDay = () => listing.date === baliToday() ? 'today' : listing.date < baliToday() ? 'past' : 'future';
  const nextOffer = () => showtimes ? nextDayInfo(showtimes, baliToday()) : null;
  const movieCount = count => `${count} ${count === 1 ? 'movie' : 'movies'}`;
  const cinemaCount = count => `${count} ${count === 1 ? 'cinema' : 'cinemas'}`;
  // Once the day's sessions are over, the notice also offers the next day's early listings.
  function nextDayButtonText(offer) {
    return offer ? `See ${offer.label.toLowerCase()}’s early listings (${movieCount(offer.movieIds.length)})` : '';
  }
  // The one notice about the saved day: listings that are not today's (warm), or a day whose sessions
  // have all started. It is never shown twice, and it carries the actions that help.
  function showNightNotice(allStarted, subject = '', button = '') {
    const early = compareDay === 'tomorrow';
    const text = listing && !early ? scheduleNotice(listing.date, baliToday(), {allStarted, subject}) : '';
    nightNotice.hidden = !text; nightText.textContent = text;
    const stale = Boolean(text) && listing.date !== baliToday();
    nightNotice.classList.toggle('is-stale', stale);
    // Listings that are not today's lead with today's early listings, the action most people want.
    if (stale) nightNotice.append(nightText, seeNextDay, showPast); else nightNotice.append(nightText, showPast, seeNextDay);
    showPast.hidden = !text || !button; showPast.textContent = button;
    const offer = text && compareDay === 'today' ? nextOffer() : null;
    seeNextDay.hidden = !offer; seeNextDay.textContent = nextDayButtonText(offer);
  }
  // "Today · Tomorrow" beside the date line, shown only when the snapshot announces early listings.
  const daySwitch = document.getElementById('day-switch');
  const dayButtons = {today:document.getElementById('day-today'), tomorrow:document.getElementById('day-tomorrow')};
  function renderDaySwitch() {
    const offer = nextOffer();
    daySwitch.hidden = !offer;
    if (offer) { dayButtons.today.textContent = dayLabel(showtimes.date, baliToday()); dayButtons.tomorrow.textContent = offer.label; }
    for (const [day, button] of Object.entries(dayButtons)) button.setAttribute('aria-pressed', String(day === compareDay));
    document.getElementById('early-note').hidden = compareDay !== 'tomorrow';
  }
  let nextRequest = null, dayTicket = 0;
  function loadNextListing(offer) {
    if (nextListing?.date === offer.date) return Promise.resolve(nextListing);
    nextRequest ||= fetch('./showtimes-next.json', {cache:'no-store'})
      .then(response => { if (!response.ok) throw new Error('Early listings unavailable'); return response.json(); })
      .then(data => { if (!isNextListing(data, offer)) throw new Error('Early listings are not for the announced day'); nextListing = data; return data; })
      .finally(() => { nextRequest = null; });
    return nextRequest;
  }
  // The day Compare can show: the next day only once its listings have downloaded and match the announcement.
  async function resolveDay(day) {
    const offer = nextOffer();
    if (day !== 'tomorrow' || !offer) return {day:'today', problem:''};
    try { await loadNextListing(offer); return {day:'tomorrow', problem:''}; }
    catch { return {day:'today', problem:`${offer.label}’s early listings could not load; showing ${dayLabel(showtimes.date, baliToday()).toLowerCase()}’s listings.`}; }
  }
  function showDay(day, problem, movie = movieSelect.value, language = movieLanguage.value) {
    compareDay = day === 'tomorrow' && nextListing ? 'tomorrow' : 'today';
    listing = compareDay === 'tomorrow' ? nextListing : showtimes;
    pastShownFor = '';
    updateLanguageChoices(language);
    updateMovieChoices(movie);
    if (problem) movieDataStatus.textContent += ` · ${problem}`;
  }
  async function selectDay(day) {
    const ticket = ++dayTicket;
    const shown = await resolveDay(day);
    if (ticket !== dayTicket || !showtimes) return;
    showDay(shown.day, shown.problem);
    renderComparison(); updateMovieUrl();
  }
  Object.entries(dayButtons).forEach(([day, button]) => button.addEventListener('click', () => selectDay(day)));
  seeNextDay.addEventListener('click', async () => {
    await selectDay('tomorrow');
    const title = document.getElementById('comparison-title');
    title.tabIndex = -1; title.focus({preventScroll:true});
    title.scrollIntoView({behavior:reduceMotion?'instant':'smooth', block:'start'});
  });
  // Today's sessions show which have started and which is next; early listings show plain times.
  function markSession(span, time, next, now) {
    span.textContent = time;
    if (compareDay !== 'today') return;
    if (Date.parse(`${listing.date}T${time}:00+08:00`) <= now) {span.className = 'past-showtime'; span.title = 'Already started';}
    if (next?.time === time) {span.className = 'next-showtime'; span.textContent = `Next · ${time}`;}
  }
  // After a film is chosen or a filter reset, keyboard focus moves to the film's title instead of
  // falling back to the page when the pressed button disappears.
  function focusComparisonTitle() {
    const title = document.getElementById('comparison-title');
    title.tabIndex = -1; title.focus({preventScroll:true});
    title.scrollIntoView({behavior:reduceMotion?'instant':'smooth', block:'start'});
  }
  function renderFilmOverview() {
    filmOverview.replaceChildren();
    const listed = new Set([...movieSelect.options].map(option => option.value).filter(Boolean));
    const items = listing && !movieSelect.disabled
      ? summarizeMovies(listing.movies.filter(movie => listed.has(movie.id)), listing.screenings, listing.date, Date.now(), movieExperience()) : [];
    const day = listing ? scheduleDay() : 'future';
    const today = day === 'today';
    const early = compareDay === 'tomorrow';
    filmOverview.hidden = !items.length;
    const finished = day !== 'future' && items.length > 0 && items.every(item => !item.next);
    showNightNotice(finished);
    const label = listing ? dayLabel(listing.date, baliToday()) : '';
    const when = early ? `on presale for ${label.toLowerCase()}` : today ? 'showing today'
      : label === 'Yesterday' ? 'in yesterday’s listings' : `in the listings for ${label}`;
    filmOverview.setAttribute('aria-label', `Movies ${when}`);
    const seats = movieExperience() ? ` · ${experienceName()}` : '';
    if (items.length) comparisonSummary.textContent = `${movieCount(items.length)} ${when}${seats}.`;
    items.forEach(({movie, venues, lowest, next}) => {
      const codes = movieLanguageCodes(movie);
      const pick = document.createElement('button'); pick.type = 'button';
      const name = document.createElement('strong'); name.textContent = movie.title;
      const meta = document.createElement('span'); meta.className = 'film-meta';
      meta.textContent = [codes.length ? codes.map(languageName).join(', ') : NO_LANGUAGE,
        cinemaCount(venues), lowest !== null ? `from ${rupiah(lowest)}` : '',
        next ? `${early ? 'first' : 'next'} ${next.time}` : today && !finished ? 'no more sessions today' : ''].filter(Boolean).join(' · ');
      pick.append(name, meta);
      pick.addEventListener('click', () => {
        movieSelect.value = movie.id; renderComparison(); updateMovieUrl(true); focusComparisonTitle();
      });
      const item = document.createElement('li'); item.append(pick); filmOverview.append(item);
    });
  }
  // What you get in plain words first (the filter's words), then the cinema's own name for the room.
  function seatCell(offer) {
    const room = roomKind(offer.format);
    const cell = document.createElement('td'); cell.dataset.label = 'Seats & screen'; cell.className = 'studio';
    const kind = document.createElement('span'); kind.className = 'room-kind'; kind.dataset.kind = room.kind;
    kind.textContent = `${room.kind === 'other' ? 'Other room' : SEAT_KINDS[room.kind]}${room.threeD ? ' · 3D' : ''}`;
    const name = document.createElement('span'); name.className = 'room-name';
    name.textContent = [room.name, room.note].filter(Boolean).join(' · ');
    cell.append(kind, name);
    return cell;
  }
  function venueCell(group, note) {
    const c = group.cinema;
    const venue = document.createElement('th'); venue.scope = 'row'; venue.rowSpan = group.offers.length;
    const name = document.createElement('strong'); name.textContent = c.name;
    name.style.setProperty('--chain', colors[c.chain] || 'var(--muted)');
    const area = document.createElement('span'); area.className = 'venue-meta';
    const formats = group.offers.length > 1 && group.lowest !== null ? ` · ${group.offers.length} room types from ${rupiah(group.lowest)}` : '';
    area.textContent = `${c.area} · ${c.chain}${origin ? ' · ' + distanceText(c) : ''}${formats}`;
    const links = document.createElement('div'); links.className = 'venue-links';
    const onMap = document.createElement('button'); onMap.type = 'button'; onMap.textContent = 'Show on map';
    onMap.setAttribute('aria-label', `Show ${c.name} on map`);
    onMap.addEventListener('click', () => {
      search.value = ''; renderSearch(); setView('map', true); showCinema(c);
      pins.get(c.id)?.element.focus({preventScroll:true});
    });
    const source = document.createElement('a'); source.textContent = 'Check listing ↗'; source.href = c.scheduleUrl; source.target = '_blank'; source.rel = 'noopener';
    source.setAttribute('aria-label', `Check ${c.name} listing`);
    links.append(onMap, source); venue.append(name, area);
    if (note) { const ended = document.createElement('span'); ended.className = 'venue-ended'; ended.textContent = note; venue.append(ended); }
    venue.append(links);
    return venue;
  }
  function renderComparison() {
    renderSortChoice();
    renderDaySwitch();
    const movie = listing?.movies.find(m => m.id === movieSelect.value);
    document.getElementById('comparison-sort').hidden = !movie;
    renderMovieLanguage(movie);
    updateTrailer(movie);
    document.getElementById('comparison-title').textContent = movie?.title || 'Pick a movie to compare';
    document.getElementById('comparison-results').hidden = !movie;
    movieSource.hidden = !movie;
    if (!movie) {
      document.getElementById('comparison-summary').textContent = listing && movieSelect.disabled ? 'No movies match these filters. Try Any in Seats & screen, or Any language.' : 'Compare ticket prices and showtimes at every cinema.';
      const shown = new Set((listing?.movies || []).filter(m => languageFilterKeeps(m, movieLanguage.value)).map(m => m.id)); // as the movie list
      renderSeatChips((listing?.screenings || []).filter(s => shown.has(s.movieId)), 'movieId');
      renderFilmOverview();
      return;
    }
    filmOverview.hidden = true;
    movieSource.href = `${movie.url.replace(/\/$/, '')}/di-bali/`;
    const all = movieOffers();
    const now = Date.now();
    const languageMatches = languageFilterKeeps(movie, movieLanguage.value);
    renderSeatChips(languageMatches ? all : [], 'cinemaId');
    const offers = all.filter(s => languageMatches && matchesMovieType(s.format, movieExperience()))
      .map(s => ({...s, next:nextShowtime(listing.date, s.times, now), cinema: cinemas.find(c => c.id === s.cinemaId)})).filter(s => s.cinema);
    const priced = offers.filter(s => Number.isFinite(s.price));
    const minimum = priced.length ? Math.min(...priced.map(s => s.price)) : null;
    const maximum = priced.length ? Math.max(...priced.map(s => s.price)) : null;
    const venueCount = new Set(offers.map(s => s.cinemaId)).size;
    const dateText = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', year:'numeric', timeZone:'Asia/Makassar'}).format(new Date(`${listing.date}T12:00:00+08:00`));
    const early = compareDay === 'tomorrow';
    // Each option carries a short name that reads inside a sentence ("big seats", "XXI Premiere").
    const formatLabel = experienceName();
    // A word joiner keeps a price range on one line ("Rp30.000–Rp150.000" never breaks at the dash).
    const range = minimum === null ? '' : ` · ${rupiah(minimum)}${maximum !== minimum ? '–\u2060' + rupiah(maximum) : ''}`;
    document.getElementById('comparison-summary').textContent = `${early ? dayLabel(listing.date, baliToday()) + ' · ' : ''}${dateText} · ${venueCount ? cinemaCount(venueCount) : 'no matching listings'}${range}${movieExperience() ? ' · ' + formatLabel : ''}${priceSort.value === 'distance' && origin ? ` · nearest first, ${originLabel()}` : effectiveSort() === 'time' ? ' · soonest upcoming first' : ''}`;
    // Sort and the price note only make sense when there are results to sort and read.
    document.getElementById('comparison-sort').hidden = !offers.length;
    const day = scheduleDay();
    const today = day === 'today';
    const groups = groupOffersByCinema(offers, effectiveSort(), distance);
    const allPast = day !== 'future' && groups.length > 0 && groups.every(group => group.next === null);
    const showRows = !allPast || pastShownFor === movie.id;
    comparisonTable.hidden = !showRows;
    comparisonNote.hidden = !showRows || !groups.length;
    showPast.setAttribute('aria-expanded', String(showRows));
    const pastDay = today ? 'today’s past sessions' : dayLabel(listing.date, baliToday()) === 'Yesterday' ? 'yesterday’s sessions' : 'past sessions';
    showNightNotice(allPast, ' for this movie',
      allPast ? (showRows ? 'Hide past sessions' : `Show ${pastDay} (${cinemaCount(groups.length)})`) : '');
    comparisonRows.replaceChildren();
    groups.forEach(group => {
      const ended = group.next === null && !allPast;
      const note = ended ? (today ? 'No more sessions today' : effectiveSort() === 'time' ? 'No upcoming sessions in this schedule' : '') : '';
      group.offers.forEach((offer, index) => {
        const row = document.createElement('tr');
        row.className = index ? 'venue-more' : 'venue-first';
        if (ended && today) row.classList.add('is-ended');
        if (!index) row.append(venueCell(group, note));
        const format = seatCell(offer);
        const price = document.createElement('td'); price.dataset.label = 'Ticket price'; price.className = 'ticket-price';
        const amount = document.createElement('strong'); amount.textContent = Number.isFinite(offer.price) ? rupiah(offer.price) : 'Not listed'; price.append(amount);
        if (offer.price !== null && offer.price === minimum) {
          const badge = document.createElement('span'); badge.className = 'lowest-price'; badge.textContent = 'Lowest listed'; price.append(badge);
        }
        const times = document.createElement('td'); times.dataset.label = 'Showtimes · WITA'; times.className = 'showtimes';
        offer.times.forEach(time => {
          const span = document.createElement('span');
          markSession(span, time, offer.next, now);
          times.append(span);
        });
        row.append(format, price, times); comparisonRows.append(row);
      });
    });
    renderExcluded(movie, offers.length, all.length, languageMatches);
    const filteringFormats = Boolean(movieExperience());
    const listedIds = new Set((filteringFormats ? offers : all).map(s => s.cinemaId));
    const unlisted = cinemas.filter(c => !listedIds.has(c.id));
    document.getElementById('unlisted-venues').hidden = !unlisted.length;
    document.getElementById('unlisted-summary').textContent = `${cinemaCount(unlisted.length)} ${unlisted.length === 1 ? 'doesn’t' : 'don’t'} list ${filteringFormats ? `it in ${formatLabel}` : 'this movie'}`;
    document.getElementById('unlisted-names').textContent = `${unlisted.map(c => c.name).join(' · ')}. ${filteringFormats ? `No listing in ${formatLabel} in the saved schedule; the movie may play in other rooms.` : early ? 'No early listing yet; more movies are usually added on the day.' : 'Not in the saved schedule, which doesn’t always mean it isn’t showing.'}`;
    const refreshed = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Asia/Makassar'}).format(new Date(listing.refreshedAt));
    const checked = early ? `early listings from ${cinemaCount(new Set(listing.screenings.map(s => s.cinemaId)).size)}` : `${listing.sources.length} cinema schedules checked`;
    document.getElementById('comparison-updated').textContent = `Source: JadwalNonton · ${checked} · refreshed ${refreshed} WITA. A listed price can follow the first showtime, so the final price may differ.`;
  }
  // When a filter leaves the picked movie without rows, say which filter and offer to reset it.
  function renderExcluded(movie, shown, listed, languageMatches) {
    const resetFilter = !shown && listed ? (languageMatches ? 'format' : 'language') : '';
    document.getElementById('comparison-empty').hidden = shown > 0;
    // The "Language not listed" filter hides a movie whose language IS listed: say which language it has.
    const known = movieLanguageCodes(movie).map(languageName).join(', ');
    document.getElementById('comparison-empty-text').textContent = resetFilter === 'language'
      ? (movieLanguage.value === 'unknown' ? `${movie.title} has a listed language: ${known}.` : `${movie.title} is not listed in ${movieLanguage.selectedOptions[0].textContent}.`)
      : resetFilter === 'format' ? `No listings for ${movie.title} in ${experienceName()}.` : 'No listings for this movie.';
    comparisonReset.hidden = !resetFilter;
    comparisonReset.dataset.filter = resetFilter;
    comparisonReset.textContent = resetFilter === 'language' ? 'Show any language' : 'Show any seats or screen';
  }
  // index.html starts the cinema and schedule downloads; each is used once, then requests are fresh.
  const earlyRequests = window.cinemaRequests || {};
  function takeEarlyRequest(name, fallback) {
    const request = earlyRequests[name];
    earlyRequests[name] = null;
    return request || fallback();
  }
  // Settings' footer: when the listings were last refreshed, next to when the locations were checked.
  const listingsRefreshed = document.getElementById('listings-refreshed');
  function listingsRefreshedText(refreshedAt) {
    const time = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Asia/Makassar'}).format(new Date(refreshedAt));
    return `Listings refreshed ${`${time} WITA`.replaceAll(' ', '\u00a0')}`; // the time never breaks across lines
  }
  async function loadMovies({since} = {}) {
    try {
      const response = await (since ? fetch(`./showtimes.json?refresh=${Date.now()}`, {cache:'no-store'})
        : takeEarlyRequest('showtimes', () => fetch('./showtimes.json', {cache:'no-store'})));
      if (!response.ok) throw new Error('Movie listings unavailable');
      const data = await response.json();
      if (!Array.isArray(data.movies) || !data.movies.length || !Array.isArray(data.screenings)) throw new Error('Invalid movie listings');
      if (since && (!Number.isFinite(Date.parse(data.refreshedAt)) || Date.parse(data.refreshedAt) < Date.parse(since))) throw new Error('Waiting for the published snapshot');
      if (!cinemas.length) throw new Error('Cinema locations are still loading');
      const preferred = showtimes ? movieSelect.value : requestedMovie || '';
      const preferredLanguage = showtimes ? movieLanguage.value : requestedLanguage;
      const wantedDay = compareDay === 'tomorrow' || requestedDay ? 'tomorrow' : 'today';
      requestedDay = '';
      showtimes = data;
      if (Number.isFinite(Date.parse(data.refreshedAt))) { listingsRefreshed.textContent = ` · ${listingsRefreshedText(data.refreshedAt)}`; listingsRefreshed.hidden = false; }
      nextListing = null; // a newer snapshot may announce different early listings
      window.CinemaMovieAlerts?.update(data);
      renderMapLabel(); // an open cinema popup now lists this schedule's films
      const ticket = ++dayTicket;
      const shown = await resolveDay(wantedDay);
      if (ticket === dayTicket) showDay(shown.day, shown.problem, preferred, preferredLanguage);
      if (preferred && !movieSelect.value) movieDataStatus.textContent += ' · The linked movie isn’t in these listings.';
      renderComparison(); updateMovieUrl();
      return {refreshedAt:data.refreshedAt};
    } catch (error) {
      if (since || showtimes) throw error;
      movieSelect.replaceChildren(new Option('Movies unavailable', ''));
      movieDataStatus.replaceChildren();
      movieDataStatus.append('Movie listings could not load. ', sourceListingLink('Browse current Bali schedules ↗'));
    }
  }
  window.CinemaData = Object.freeze({reload:loadMovies});
  window.addEventListener('cinema:choose-movie',event=>{
    if(!showtimes?.movies.some(movie=>movie.id===event.detail)) return;
    // The popup lists today's films, so Compare returns to today for them.
    ++dayTicket; setMovieExperience(''); showDay('today', '', event.detail, '');
    renderComparison(); setView('movies', true); focusComparisonTitle();
  });
  window.addEventListener('popstate', event => restoreFromHistory(event.state));
  function switchView(view) {
    setView(view, true);
    if(matchMedia('(max-width:860px)').matches) window.scrollTo(0,0);
  }
  document.getElementById('view-map').addEventListener('click', () => switchView('map'));
  document.getElementById('view-movies').addEventListener('click', () => switchView('movies'));
  movieLanguage.addEventListener('change', () => {updateMovieChoices(); renderComparison(); updateMovieUrl();});
  movieSelect.addEventListener('change', () => {updateMovieChoices(); renderComparison(); updateMovieUrl(true);});
  priceSort.addEventListener('change', () => {
    renderComparison(); updateMovieUrl();
    keepResultsInView();
  });
  function chooseExperience(value) {
    setMovieExperience(value);
    updateMovieChoices(); renderComparison(); updateMovieUrl();
  }
  // After a chip or Sort change the page never jumps to the top. If the first result is no longer on screen,
  // the toolbar (chips and Sort) moves to the top, under the phone's sticky bar, with the first rows below it.
  const comparisonTools = document.querySelector('.comparison-tools');
  function keepResultsInView() {
    const first = comparisonTable.hidden ? null : comparisonRows.firstElementChild || (filmOverview.hidden ? null : filmOverview.firstElementChild);
    if (!first) return;
    const toolsTop = comparisonTools.getBoundingClientRect().top, firstTop = first.getBoundingClientRect().top;
    if (toolsTop >= 0 && firstTop + RESULT_PEEK <= window.innerHeight) return;
    comparisonTools.scrollIntoView({block:'start', behavior:reduceMotion ? 'instant' : 'smooth'});
  }
  const RESULT_PEEK = 96; // enough of the first result to read its cinema and price
  // "What do these mean?" beside the chips: Settings opens on the room guide, unfolded and focused.
  function openRoomGuide(source) {
    const menu = document.getElementById('settings-menu'), guide = document.getElementById('room-guide');
    if (!menu.matches(':popover-open')) menu.showPopover({source});
    guide.open = true;
    guide.querySelector('summary').focus({preventScroll:true});
    guide.scrollIntoView({block:'start', behavior:reduceMotion ? 'instant' : 'smooth'});
  }
  document.getElementById('room-guide-open').addEventListener('click', event => openRoomGuide(event.currentTarget));
  seatChips.addEventListener('click', event => {
    const chip = event.target.closest('.seat-chip');
    if (!chip) return;
    let value = chip.dataset.value;
    if (value === movieExperience()) {
      if (chip.dataset.tier !== 'room') return; // the chosen kind stays chosen; Any is the way back
      value = SEAT_ROOMS[value]; // pressing the chosen chain's room again shows all big seats
    }
    chooseExperience(value);
    keepResultsInView();
  });
  sortHeads.forEach(head => head.addEventListener('click', () => {
    if (priceSort.value === head.dataset.sort) return;
    priceSort.value = head.dataset.sort;
    priceSort.dispatchEvent(new Event('change'));
  }));
  comparisonReset.addEventListener('click', () => {
    if (comparisonReset.dataset.filter === 'language') movieLanguage.value = '';
    else setMovieExperience('');
    updateMovieChoices(); renderComparison(); updateMovieUrl(); focusComparisonTitle();
  });
  // The location answer appears beside the map; while the hint is open, show it here as well,
  // but never the map's idle sentence, which would repeat the hint's own.
  const sortHintStatus = document.getElementById('sort-hint-status');
  function mirrorPointStatus() {
    if (document.getElementById('sort-hint').hidden) return;
    sortHintStatus.textContent = pointStatus.textContent === NO_POINT ? '' : pointStatus.textContent;
  }
  document.getElementById('sort-use-location').addEventListener('click', () => { useLocation.click(); mirrorPointStatus(); });
  new MutationObserver(mirrorPointStatus).observe(pointStatus, {childList:true, characterData:true, subtree:true});
  // Or the centre of an area: straight-line distances from there, said so in the results.
  const sortAreas = document.getElementById('sort-areas');
  sortAreas.addEventListener('click', event => {
    const button = event.target.closest('button[data-area]');
    if (!button) return;
    setOrigin([Number(button.dataset.lng), Number(button.dataset.lat)], button.dataset.area);
  });
  // Nearest needs a starting point: choose it on the map, then come back to the same comparison.
  function chooseFromCompare() {
    returnToCompare = true;
    switchView('map');
    if (!choosing) choosePoint.click();
  }
  document.getElementById('sort-choose-point').addEventListener('click', chooseFromCompare);
  // Keep next-session ordering and the film overview current while preserving focus on any result.
  function refreshUpcoming() {
    if (comparing && (effectiveSort() === 'time' || !movieSelect.value) && !document.hidden && !document.getElementById('comparison').contains(document.activeElement)) renderComparison();
  }
  window.setInterval(refreshUpcoming, 30000);
  document.addEventListener('visibilitychange', refreshUpcoming);
  if (requestedMovie || requestedExperience || requestedSort || requestedLanguage || requestedDay) setView('movies');

  function cinemaIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    svg.setAttribute('fill','none'); svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.8'); svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    const frame = document.createElementNS(svg.namespaceURI,'rect');
    frame.setAttribute('x','3'); frame.setAttribute('y','4'); frame.setAttribute('width','18');
    frame.setAttribute('height','16'); frame.setAttribute('rx','2');
    const perforations = document.createElementNS(svg.namespaceURI,'path');
    perforations.setAttribute('d','M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4');
    svg.append(frame,perforations); return svg;
  }
  function cinemaActions(c) {
    const actions = document.createElement('div'); actions.className = 'actions';
    // Opens the cinema's own place page in Google Maps, never a route (owner, 18 Dec 2026).
    // The place ID pins the exact venue; the name is what Maps searches if it cannot use the ID.
    const place = ['Google Maps',`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name)}${c.googlePlaceId ? '&query_place_id='+encodeURIComponent(c.googlePlaceId) : ''}`];
    // Without the saved schedule, the source listing is the only way to see this cinema's films;
    // with it, the popup lists them and the source listing stays a small secondary link.
    (showtimes ? [place,['JadwalNonton ↗',c.scheduleUrl]] : [['Movies & prices',c.scheduleUrl],place]).forEach(([text,url])=>{
      const a = document.createElement('a'); a.textContent=text; a.href=url; a.target='_blank'; a.rel='noopener'; actions.append(a);
      if (url === c.scheduleUrl && showtimes) { a.className = 'source-link'; a.setAttribute('aria-label', `JadwalNonton listing for ${c.name}`); }
    });
    return actions;
  }
  // The popup lists the films this cinema shows in the saved schedule; each opens in Compare.
  const FILMS_SHOWN = 3;
  let expandedFilms = null;
  function cinemaFilmList(c) {
    if (!showtimes) return null;
    const films = cinemaFilms(showtimes, c.id);
    // The same day words as Compare: after midnight in Bali the saved schedule is yesterday's until
    // the 07:17 WITA refresh, so the heading never says an old date is current. The note stays one
    // short line: a longer one pushed the movies out of a phone-sized popup.
    const today = baliToday();
    const day = showtimes.date === today ? 'today' : showtimes.date < today ? 'past' : 'future';
    const isToday = day === 'today';
    const label = dayLabel(showtimes.date, today);
    const dateText = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', timeZone:'Asia/Makassar'}).format(new Date(`${showtimes.date}T12:00:00+08:00`));
    const section = document.createElement('section'); section.className = 'cinema-films';
    const heading = document.createElement('h3'); heading.className = 'films-heading';
    heading.textContent = /\d/.test(label) ? `Saved listings · ${dateText}` : `${label} · ${dateText}`;
    section.append(heading);
    let note = '';
    if (!films.length) note = 'No movies in the saved listings.';
    else if (day === 'past') note = 'Today’s listings usually arrive around 07:17 WITA.';
    else if (isToday && films.every(film => !film.next)) note = 'All of today’s sessions have started.';
    if (note) { const p = document.createElement('p'); p.className = 'films-note'; p.textContent = note; section.append(p); }
    const shown = expandedFilms === c.id ? films : films.slice(0, FILMS_SHOWN);
    const list = document.createElement('ul'); list.className = 'film-list';
    shown.forEach(film => {
      const item = document.createElement('li');
      const button = document.createElement('button'); button.type = 'button'; button.className = 'film-today';
      if (day !== 'future' && !film.next) button.classList.add('is-past');
      const title = document.createElement('strong'); title.textContent = film.title;
      const meta = document.createElement('span');
      // One line per film, in the filter's words: one room by its kind, several as a count (all in the tooltip).
      const formats = film.formats.length > 1 ? `${film.formats.length} room types` : film.formats.length ? SEAT_KINDS[roomKind(film.formats[0]).kind] : '';
      meta.textContent = [film.next ? `Next ${film.next.time}` : isToday ? 'Started' : '', film.lowestPrice !== null ? `from ${rupiah(film.lowestPrice)}` : '', formats].filter(Boolean).join(' · ');
      button.title = `Compare this movie across cinemas · ${film.formats.map(format => roomKind(format).name).join(', ')}`;
      button.append(title, meta);
      button.addEventListener('click', () => window.dispatchEvent(new CustomEvent('cinema:choose-movie', {detail:film.movieId})));
      item.append(button); list.append(item);
    });
    section.append(list);
    if (films.length > shown.length) {
      const hidden = films.length - shown.length;
      const more = document.createElement('button'); more.type = 'button'; more.className = 'films-more';
      more.textContent = `${hidden} more ${hidden === 1 ? 'movie' : 'movies'}`;
      more.addEventListener('click', () => {
        expandedFilms = c.id; renderMapLabel();
        labelPopup?.getElement().querySelectorAll('.film-today')[shown.length]?.focus();
      });
      section.append(more);
    }
    return section;
  }
  function scheduleLabelExit(id) {
    window.clearTimeout(labelExitTimer);
    labelExitTimer = window.setTimeout(()=>{
      if(labelPopup?.getElement()?.contains(document.activeElement)) return;
      if(hovered===id) hovered=null;
      renderMapLabel();
    },200);
  }
  function renderMapLabel() {
    const id = hovered || focused || selected;
    const cinema = cinemas.find(c=>c.id===id);
    pins.forEach(pin=>pin.element.removeAttribute('aria-describedby'));
    if (!map || !cinema || pins.get(id)?.element.style.display === 'none' || choosing || comparing) {
      if(labelPopup) labelPopup.remove();
      return;
    }
    const content = document.createElement('div'); content.id = 'cinema-map-label';
    const name = document.createElement('strong'); name.textContent = cinema.name;
    const area = document.createElement('span'); area.textContent = `${cinema.area} · ${cinema.chain}${origin ? ' · '+distanceText(cinema) : ''}`;
    const address = document.createElement('p'); address.className = 'cinema-address'; address.textContent = cinema.address;
    content.append(name,area,address);
    if(cinema.accuracy !== 'cinema') {
      const note = document.createElement('p'); note.className = 'location-note';
      note.textContent = cinema.accuracy === 'approximate' ? 'Approximate pin · Google Maps shows the venue.' : 'Pin marks the mall location.';
      content.append(note);
    }
    // The links stay in view above the film list, which scrolls inside the popup on a small map.
    content.append(cinemaActions(cinema));
    const films = cinemaFilmList(cinema);
    if (films) content.append(films);
    content.addEventListener('mouseenter',()=>window.clearTimeout(labelExitTimer));
    content.addEventListener('mouseleave',()=>scheduleLabelExit(cinema.id));
    content.addEventListener('focusin',()=>{window.clearTimeout(labelExitTimer);hovered=cinema.id;});
    content.addEventListener('focusout',event=>{if(!content.contains(event.relatedTarget))scheduleLabelExit(cinema.id);});
    const anchor = id === selected ? 'bottom' : undefined;
    if(!labelPopup || labelAnchor !== anchor) {
      labelPopup?.remove(); labelAnchor = anchor;
      labelPopup = new maplibregl.Popup({closeButton:false,closeOnClick:false,focusAfterOpen:false,anchor,offset:24,maxWidth:'270px',className:'cinema-label'});
    }
    const mapBox = map.getContainer();
    labelPopup.setMaxWidth(`${Math.min(270, mapBox.clientWidth - 24)}px`);
    labelPopup.setLngLat(cinema.coordinates).setDOMContent(content).addTo(map);
    labelPopup.getElement().style.setProperty('--popup-max-height', `${Math.max(100, mapBox.clientHeight - 76)}px`);
    labelPopup.getElement().setAttribute('role','group');
    labelPopup.getElement().setAttribute('aria-label',cinema.name);
    pins.get(id).element.setAttribute('aria-describedby',content.id);
  }

  function distance(c) {
    const radians = degrees => degrees * Math.PI / 180;
    const [lon1, lat1] = origin.map(radians), [lon2, lat2] = c.coordinates.map(radians);
    const a = Math.sin((lat2-lat1)/2)**2 + Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2;
    return 6371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0,1-a)));
  }
  function returnFromChoosing() {
    if (!returnToCompare) return;
    returnToCompare = false;
    setView('movies', true);
    // A point was set: show the re-sorted results. Cancelled: focus goes back to the button that left.
    if (origin) { focusComparisonTitle(); return; }
    const trigger = document.getElementById('sort-choose-point');
    trigger.focus({preventScroll:true}); trigger.scrollIntoView({behavior:reduceMotion?'instant':'smooth', block:'center'});
  }
  function distanceText(c) { return `${distance(c).toFixed(1)} km away`; }
  function originLabel() {
    return originArea ? `straight line from the centre of ${originArea}` : 'straight line from your starting point';
  }
  function setChoosing(value) {
    choosing = value; choosePoint.textContent = value ? 'Cancel choosing' : 'Choose on map';
    const comparedTitle = returnToCompare ? listing?.movies.find(movie => movie.id === movieSelect.value)?.title : '';
    pointHint.textContent = comparedTitle ? `Tap your starting point on the map, then you go back to ${comparedTitle}.` : 'Pick your starting point on the map.';
    choosePoint.setAttribute('aria-pressed',String(value)); pointHint.hidden = !value;
    if (map) map.getCanvas().style.cursor = value ? 'crosshair' : '';
    renderMapLabel();
  }
  function renderOriginMarker() {
    if (originMarker) { originMarker.remove(); originMarker = null; }
    if (!origin || !map) return;
    const element = document.createElement('div'); element.className = 'origin-pin'; element.title = 'You · starting point';
    const dot = document.createElement('span'); dot.className = 'origin-dot';
    const label = document.createElement('span'); label.className = 'origin-label'; label.textContent = originArea || 'You';
    element.append(dot,label);
    originMarker = new maplibregl.Marker({element}).setLngLat(origin).addTo(map);
    element.setAttribute('aria-label','You · starting point');
  }
  function renderOrigin() {
    clearPoint.hidden = !origin;
    pointStatus.textContent = origin ? `Nearest first · ${originLabel()}. Saved in this browser.` : NO_POINT;
    renderOriginMarker();
    renderSearch();
    if (selected) showCinema(cinemas.find(c=>c.id===selected));
    renderComparison();
  }
  function setOrigin(coords, area = '') {
    // Use my location from the Nearest hint closes the hint: keyboard focus moves from its button to the Sort it unlocked.
    const sortHint = document.getElementById('sort-hint'), hintHadFocus = sortHint.contains(document.activeElement);
    origin = coords; originArea = coords ? area : ''; setChoosing(false);
    try { if(origin) localStorage.setItem('bali-cinema-starting-point',JSON.stringify(origin)); else localStorage.removeItem('bali-cinema-starting-point'); } catch {}
    try { if(originArea) localStorage.setItem('bali-cinema-starting-area',originArea); else localStorage.removeItem('bali-cinema-starting-area'); } catch {}
    renderOrigin();
    if(origin && ready) fit([...(matched().length ? matched() : cinemas), {coordinates:origin}]);
    if(hintHadFocus && comparing && sortHint.hidden) priceSort.focus();
    returnFromChoosing();
  }

  function matched() {
    const query = normalize(search.value.trim());
    const results = cinemas.filter(c => normalize([c.name,c.area,c.chain,c.address].join(' ')).includes(query));
    return origin ? results.sort((a,b)=>distance(a)-distance(b) || a.number-b.number) : results;
  }
  function bounds(items) {
    const ext = new maplibregl.LngLatBounds();
    items.forEach(c => ext.extend(c.coordinates));
    return ext;
  }
  const fitOptions = {padding:{top:78,bottom:80,left:56,right:56},maxZoom:12.5};
  function fit(items = cinemas, duration = reduceMotion?0:700) {
    if (!map || !ready || !items.length) return;
    map.fitBounds(bounds(items), {...fitOptions,duration});
  }
  function renderSearch() {
    const results = matched(), ids = new Set(results.map(c => c.id));
    results.forEach(c => {
      const row = rows.get(c.id);
      if(row) {row.querySelector('small').textContent = `${c.area} · ${c.chain}${origin ? ' · '+distanceText(c) : ''}`; list.append(row);}
    });
    rows.forEach((row,id) => row.hidden = !ids.has(id));
    pins.forEach((pin,id) => pin.element.style.display = ids.has(id) ? '' : 'none');
    count.textContent = `${ids.size} ${ids.size === 1 ? 'cinema' : 'cinemas'}`;
    empty.hidden = ids.size > 0;
    if (selected && !ids.has(selected)) clearSelection();
    renderMapLabel();
  }
  function clearSelection() {
    selected = null;
    rows.forEach(row => row.querySelector('button').setAttribute('aria-pressed','false'));
    pins.forEach(pin => pin.element.setAttribute('aria-pressed','false'));
    renderMapLabel();
  }
  function showCinema(c) {
    selected = c.id;
    hovered = null; focused = null;
    rows.forEach((row,id) => row.querySelector('button').setAttribute('aria-pressed',String(id===selected)));
    pins.forEach((pin,id) => {pin.element.setAttribute('aria-pressed',String(id===selected));pin.element.style.zIndex = id===selected ? '5' : '1';});
    renderMapLabel();
    if (map) {
      // Put the entire popup above the pin, rather than centering only the pin.
      const popupHeight = labelPopup?.getElement().offsetHeight || 0;
      const offsetY = Math.max(0, popupHeight + 24 + 16 - map.getContainer().clientHeight / 2);
      // essential: MapLibre turns a non-essential flyTo into jumpTo under reduced motion and drops
      // the offset, leaving a tall popup above the map's top edge. reduceMotion already sets duration 0.
      map.flyTo({center:c.coordinates,offset:[0,offsetY],zoom:Math.max(12.5,map.getZoom()),duration:reduceMotion?0:800,essential:true});
    }
    if(matchMedia('(max-width:860px)').matches) {
      const view=document.getElementById('map-view'), bounds=view.getBoundingClientRect();
      if(bounds.top<64 || bounds.bottom>innerHeight) view.scrollIntoView({block:'start',behavior:reduceMotion?'instant':'smooth'});
    }
  }
  function buildList() {
    cinemas.forEach(c => {
      const li = document.createElement('li'); li.dataset.id = c.id;
      const button = document.createElement('button'); button.type = 'button'; button.className = 'cinema-row';
      button.setAttribute('aria-pressed','false'); button.setAttribute('aria-label',`${c.name}, ${c.area}`);
      const symbol = document.createElement('span'); symbol.className = 'cinema-symbol'; symbol.style.setProperty('--pin',colors[c.chain]); symbol.append(cinemaIcon());
      const text = document.createElement('span'); text.className='row-text';
      const name = document.createElement('strong'); name.textContent=c.name;
      const meta = document.createElement('small'); meta.textContent=`${c.area} · ${c.chain}`;
      text.append(name,meta); button.append(symbol,text); button.addEventListener('click',()=>showCinema(c));
      li.append(button); list.append(li); rows.set(c.id,li);
    });
    renderSearch();
  }
  function startMap() {
    if (!window.maplibregl) {
      notice.textContent = 'The map is unavailable in this browser. You can still browse cinemas and open them in Google Maps.';
      home.disabled = true; choosePoint.disabled = true; return;
    }
    try {
      // Open already fitted to the cinemas: the first tiles fetched are the ones shown
      // (a fixed start zoom fetched a second set of tiles when it fitted after loading).
      map = new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/positron',bounds:bounds(cinemas),fitBoundsOptions:fitOptions,minZoom:7,maxZoom:17,attributionControl:false,cooperativeGestures:matchMedia('(pointer:coarse)').matches});
    } catch (error) {
      console.error('Unable to initialize the cinema map:', error);
      notice.textContent = 'The map is unavailable in this browser. You can still browse cinemas and open them in Google Maps.';
      home.disabled = true; choosePoint.disabled = true; return;
    }
    map.addControl(new maplibregl.AttributionControl({compact:false}),'bottom-right');
    map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
    map.dragRotate.disable(); map.touchZoomRotate.disableRotation();
    cinemas.forEach(c => {
      const element = document.createElement('button'); element.type='button'; element.className='map-pin';
      element.append(cinemaIcon()); element.style.setProperty('--pin',colors[c.chain]);
      element.setAttribute('aria-label',`Show ${c.name} on the map`); element.setAttribute('aria-pressed','false');
      element.addEventListener('mouseenter',()=>{window.clearTimeout(labelExitTimer);hovered=c.id;renderMapLabel();});
      element.addEventListener('mouseleave',()=>scheduleLabelExit(c.id));
      element.addEventListener('focus',()=>{focused=c.id;hovered=null;renderMapLabel();});
      element.addEventListener('blur',event=>{
        if(focused===c.id)focused=null;
        if(labelPopup?.getElement()?.contains(event.relatedTarget)){hovered=c.id;return;}
        renderMapLabel();
      });
      element.addEventListener('click',event => {if(choosing){event.stopPropagation();setOrigin(c.coordinates);}else showCinema(c);});
      const marker = new maplibregl.Marker({element}).setLngLat(c.coordinates).addTo(map);
      element.setAttribute('aria-label',`Show ${c.name} on the map`);
      pins.set(c.id,{element,marker});
    });
    let usingBackup=false, mapTimer;
    const retryMap=document.getElementById('retry-map');
    function backupMap() {
      if(ready || usingBackup) return;
      usingBackup=true;
      clearTimeout(mapTimer);
      notice.hidden=false; notice.textContent='Loading the backup map…';
      // Raster tiles do not depend on the font/sprite requests that can stall
      // the vector map on mobile connections. Normal browser caching applies.
      map.setStyle({version:8,sources:{backup:{type:'raster',
        tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,
        attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'}},
        layers:[{id:'backup',type:'raster',source:'backup'}]},{diff:false});
      mapTimer=setTimeout(()=>{
        if(!ready) {notice.textContent='The map could not connect. Check your connection, then retry.';retryMap.hidden=false;}
      },12000);
    }
    // fit(…, 0) only corrects for a container resized while loading; otherwise it changes nothing.
    map.once('load',()=>{ready=true;clearTimeout(mapTimer);notice.hidden=true;retryMap.hidden=true;fit(cinemas,0);if(selected)showCinema(cinemas.find(c=>c.id===selected));});
    map.on('click',event=>{
      const target = event.originalEvent?.target;
      if(target instanceof Element && target.closest('.map-pin, .cinema-label, .maplibregl-ctrl')) return;
      if(choosing){setOrigin([event.lngLat.lng,event.lngLat.lat]);return;}
      window.clearTimeout(labelExitTimer);
      hovered=null;focused=null;
      clearSelection();
    });
    map.on('error',()=>{if(!ready && !usingBackup) backupMap();});
    mapTimer=setTimeout(backupMap,12000);
    retryMap.addEventListener('click',()=>{
      retryMap.hidden=true; usingBackup=false; backupMap();
    });
    // Android's installed app and Chrome have different viewport heights.
    new ResizeObserver(()=>{
      map.resize();
      if(selected && !comparing) showCinema(cinemas.find(c=>c.id===selected));
    }).observe(document.getElementById('map'));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden) map.resize();});
    renderOriginMarker();
    renderSearch();
  }
  // MapLibre is the deferred script after this one, so it has run (or failed) by DOMContentLoaded.
  // The map starts once the cinemas and MapLibre are both here, and only while the map is shown.
  document.addEventListener('DOMContentLoaded',()=>{mapLibraryDone=true;requestMap();},{once:true});
  function requestMap() {
    if (mapStarted || comparing || !cinemas.length || !(window.maplibregl || mapLibraryDone)) return;
    mapStarted = true;
    startMap();
  }
  search.addEventListener('input',renderSearch);
  search.addEventListener('keydown',event=>{
    if(event.key==='Enter'){const results=matched();if(results.length)showCinema(results[0]);}
    if(event.key==='Escape'){search.value='';renderSearch();clearSelection();}
  });
  document.getElementById('clear-search').addEventListener('click',()=>{search.value='';renderSearch();search.focus();});
  home.addEventListener('click',()=>{search.value='';clearSelection();renderSearch();fit();});
  function cancelChoosing() { setChoosing(false); returnFromChoosing(); }
  choosePoint.addEventListener('click',()=>{
    if(choosing){cancelChoosing();return;}
    setChoosing(true);
    if(matchMedia('(max-width:860px)').matches) document.getElementById('map-view').scrollIntoView({block:'start',behavior:reduceMotion?'instant':'smooth'});
  });
  clearPoint.addEventListener('click',()=>setOrigin(null));
  useLocation.addEventListener('click',()=>{
    if(!navigator.geolocation){pointStatus.textContent='Location is unavailable. Choose a point on the map instead.';return;}
    useLocation.disabled = true; useLocation.textContent = 'Finding location…'; pointStatus.textContent = 'Allow location access if your browser asks.';
    navigator.geolocation.getCurrentPosition(position=>{
      useLocation.disabled = false; useLocation.textContent = 'Use my location';
      setOrigin([position.coords.longitude,position.coords.latitude]);
      if(position.coords.accuracy > 1000) pointStatus.textContent = 'Approximate location · distances may be less accurate. Choose on map to adjust.';
    },error=>{
      useLocation.disabled = false; useLocation.textContent = 'Try location again';
      const android = /Android/i.test(navigator.userAgent);
      const help = android
        ? 'On your phone, swipe down and turn on Location (GPS), then allow location for Chrome or this app. Tap Try location again, or Choose on map.'
        : 'Turn on your device’s Location setting and allow location for this site, then try again. You can also Choose on map.';
      const reason = error.code === 1 ? 'Location access is off or blocked.' : error.code === 3 ? 'Finding your location took too long.' : 'Your location is unavailable.';
      pointStatus.textContent = `${reason} ${help}`;
    },{enableHighAccuracy:false,timeout:15000,maximumAge:60000});
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){hovered=null;focused=null;clearSelection();cancelChoosing();}});
  takeEarlyRequest('cinemas',()=>fetch('./cinemas.json')).then(response=>{if(!response.ok)throw new Error('Data unavailable');return response.json();}).then(data=>{
    cinemas=data.cinemas;buildList();requestMap();renderOrigin();loadMovies();
  }).catch(showDataFailure);
  // JadwalNonton's Bali listing: where to go when this site's data cannot load.
  function sourceListingLink(text) {
    const source = document.createElement('a');
    source.href = 'https://jadwalnonton.com/bioskop/di-bali/'; source.target = '_blank'; source.rel = 'noopener'; source.textContent = text;
    return source;
  }
  // Without the cinema list nothing else can load: both views say so (Compare would otherwise say
  // "Loading" forever), with the source listing and a retry.
  function showDataFailure() {
    count.textContent = 'Unable to load'; notice.textContent = 'Cinema data could not load. Check your connection and try again.';
    const error = document.createElement('li'); error.className = 'empty';
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again';
    retry.addEventListener('click', () => location.reload());
    error.append('Cinema data could not load. ', sourceListingLink('Open the source listing ↗'), retry);
    list.append(error); home.disabled = true;
    movieSelect.replaceChildren(new Option('Movies unavailable', '')); movieSelect.disabled = true;
    movieDataStatus.replaceChildren('Cinema data could not load. ', sourceListingLink('Browse current Bali schedules ↗'));
  }

  // Visitor analytics: Counterscale (github.com/benvinegar/counterscale), self-hosted on Cloudflare;
  // see analytics/README.md. It loads after the page has loaded, so it never competes with the page.
  // The owner's signed-in devices are not counted.
  const ANALYTICS = 'https://counterscale.honeymooninbali.workers.dev';
  function startAnalytics() {
    if (window.CinemaOwner?.hasSavedSignIn) return;
    const script = document.createElement('script');
    script.id = 'counterscale-script';
    script.dataset.siteId = 'bali-cinema-map';
    script.src = `${ANALYTICS}/tracker.js`;
    document.head.append(script);
  }
  if (document.readyState === 'complete') startAnalytics(); else window.addEventListener('load', startAnalytics, {once: true});
})();
