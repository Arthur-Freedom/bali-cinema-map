'use strict';
// The page's state lives in the address: what you look at (a movie, a cinema), the filters, the sort, the clock
// ("Showing from", at=HH:MM) and the day. createStore is its only writer. Views push a history entry, so Back
// returns to them; filters, the sort and the clock replace the current one. Runs in Node for the tests.
(function (root) {
  const U = root.CinemaShowtimes || (typeof require === 'function' ? require('./showtime-utils.js') : null);
  // Area centres for "Nearest from where?": visitors know where they are staying. Straight lines from here.
  const AREAS = [
    {id:'canggu', name:'Canggu', lat:-8.6478, lng:115.1385},
    {id:'seminyak', name:'Seminyak', lat:-8.6913, lng:115.1682},
    {id:'kuta', name:'Kuta', lat:-8.7180, lng:115.1710},
    {id:'jimbaran', name:'Jimbaran', lat:-8.7900, lng:115.1600},
    {id:'nusa-dua', name:'Nusa Dua', lat:-8.8000, lng:115.2300},
    {id:'uluwatu', name:'Uluwatu', lat:-8.8150, lng:115.0880},
    {id:'sanur', name:'Sanur', lat:-8.6880, lng:115.2620},
    {id:'denpasar', name:'Denpasar', lat:-8.6560, lng:115.2160},
    {id:'ubud', name:'Ubud', lat:-8.5069, lng:115.2625},
  ];
  // The experience parameter combines seat families with commas. A chain room replaces big-seats. Each name reads inside a sentence ("in big seats").
  const EXPERIENCES = {'':'any seats or screen', 'big-seats':'big seats', imax:'big-screen rooms', regular:'regular seats', other:'other rooms',
    premiere:'XXI Premiere', vip:'Cinépolis VIP', executive:'Denpasar Cineplex Executive'};
  // Soonest is the default (owner, 18 Dec 2026): the question is "what can I still see".
  const SORTS = {time:'Soonest', price:'Cheapest', distance:'Nearest'};
  const DEFAULT_SORT = 'time';
  // "Showing from": 09:00 to 23:45 in quarter hours.
  const CLOCK = {min:540, max:1425, step:15};
  const KEYS = {sort:'bali-cinema-sort', point:'bali-cinema-starting-point', area:'bali-cinema-starting-area'};
  const LANGUAGE = /^(?:[a-z]{2,3}|unknown)$/;
  const OWN_PARAMS = ['movie', 'cinema', 'experience', 'language', 'sort', 'at', 'from', 'day', 'format', 'by'];

  function seatChoices(value) {
    const choices = new Map();
    for (let token of (value || '').split(',')) {
      if (token === 'deluxe') token = 'regular';
      if (token === 'premium') token = 'big-seats';
      if (token && Object.hasOwn(EXPERIENCES, token)) choices.set(U.SEAT_ROOMS[token] || token, token);
    }
    return choices;
  }
  const normalizeExperience = value => [...seatChoices(value).values()].join(',');
  const pad = number => String(number).padStart(2, '0');
  const hhmm = minutes => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
  function parseClock(text) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text || '');
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }
  function read(storage, key) { try { return storage?.getItem(key) ?? null; } catch { return null; } }
  function write(storage, key, value) { try { if (value === null) storage?.removeItem(key); else storage?.setItem(key, value); } catch { /* private mode: keep it for this visit only */ } }

  // A starting point: an area centre (in the link, as from=seminyak) or a point from the map or your location
  // (kept in this browser only: a shared link never carries where someone is).
  const areaOrigin = area => ({kind:'area', id:area.id, name:area.name, lng:area.lng, lat:area.lat});
  function savedOrigin(storage) {
    try {
      const point = JSON.parse(read(storage, KEYS.point));
      if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) return null;
      const area = AREAS.find(item => item.name === read(storage, KEYS.area));
      return area ? areaOrigin(area) : {kind:'point', id:'', name:'your starting point', lng:point[0], lat:point[1]};
    } catch { return null; }
  }
  function saveOrigin(storage, origin) {
    write(storage, KEYS.point, origin ? JSON.stringify([origin.lng, origin.lat]) : null);
    write(storage, KEYS.area, origin?.kind === 'area' ? origin.name : null);
  }
  function rememberedSort(storage) {
    const sort = read(storage, KEYS.sort);
    return Object.hasOwn(SORTS, sort || '') ? sort : DEFAULT_SORT;
  }

  function readState(href, storage) {
    const params = new URL(href).searchParams;
    const sort = params.get('sort'), from = params.get('from');
    const area = AREAS.find(item => item.id === from);
    const movie = params.get('movie') || '', cinema = params.get('cinema') || '';
    return {
      movie: movie.length <= 120 ? movie : '',
      cinema: /^[a-z0-9-]{1,60}$/.test(cinema) ? cinema : '',
      format: (params.get('format') || '').slice(0, 100),
      byTime: Boolean(cinema) && params.get('by') === 'time',
      experience: normalizeExperience(params.get('experience')),
      language: LANGUAGE.test(params.get('language') || '') ? params.get('language') : '',
      // A sort in the link always wins; without one, the visitor's last choice.
      sort: Object.hasOwn(SORTS, sort || '') ? sort : rememberedSort(storage),
      at: parseClock(params.get('at')),
      day: params.get('day') === 'tomorrow' ? 'tomorrow' : 'today',
      origin: area ? areaOrigin(area) : savedOrigin(storage),
    };
  }
  // The address for a state. Parameters this page does not own (?new= from an alert) are kept.
  function writeHref(href, state) {
    const url = new URL(href);
    const linkedSort = url.searchParams.has('sort');
    const set = (name, value) => { if (value) url.searchParams.set(name, value); else url.searchParams.delete(name); };
    set('movie', state.movie);
    set('cinema', state.cinema);
    set('format', state.format);
    set('by', state.cinema && state.byTime ? 'time' : '');
    set('experience', state.experience);
    set('language', state.language);
    // The sort orders a movie's cinemas; elsewhere it stays remembered but out of the link. A sort the link
    // already names stays in it, so the link keeps winning over a remembered choice after a filter or a reload.
    set('sort', state.movie && !state.cinema && (state.sort !== DEFAULT_SORT || linkedSort) ? state.sort : '');
    set('at', state.at === null ? '' : hhmm(state.at));
    set('from', state.origin?.kind === 'area' ? state.origin.id : '');
    set('day', state.day === 'tomorrow' ? 'tomorrow' : '');
    return url.href.replace(/%2F/g, '/');
  }
  const ownParamsIn = href => OWN_PARAMS.some(name => new URL(href).searchParams.has(name));

  // The only writer of the state. `push` adds a history entry (a view: a movie, a cinema); everything else replaces.
  // It also owns what only this visit knows: unfolded "N earlier" times, the playing trailer, a location answer.
  function createStore({location, history, storage = null, onChange = () => {}}) {
    let state = readState(location.href, storage);
    let ui = {expanded:new Set(), trailer:'', whereStatus:'', stills:false, picking:false};
    function commit(next, push) {
      const href = writeHref(location.href, next);
      const entry = push && href !== location.href
        ? {island:1, previous:location.href}
        : {...history.state, island:1};
      if (push && href !== location.href) history.pushState(entry, '', href);
      else history.replaceState(entry, '', href);
      if (next.movie !== state.movie) ui = {...ui, trailer:''};
      state = next;
      onChange(state);
    }
    return {
      get previous() {
        if (!history.state?.previous) return null;
        return readState(history.state.previous, storage);
      },
      get state() { return state; },
      get ui() { return ui; },
      setUi(changes) { ui = {...ui, ...changes}; onChange(state); },
      go(changes, {push = false} = {}) { commit({...state, ...changes}, push); },
      // A sort the visitor picks is remembered for the next visit; one that came with a link is not.
      chooseSort(sort) {
        if (!Object.hasOwn(SORTS, sort)) return;
        write(storage, KEYS.sort, sort);
        commit({...state, sort}, false);
      },
      setOrigin(origin) {
        saveOrigin(storage, origin);
        commit({...state, origin, sort:origin ? 'distance' : state.sort}, false);
      },
      // Back and Forward: the entry's address says what to show. Nothing is pushed while restoring.
      restore() { state = readState(location.href, storage); onChange(state); },
    };
  }

  // What the views ask for. Browser-only effects (focus, scrolling, location, the map) come from env.
  function createActions(store, env = {}) {
    const run = (name, ...args) => (typeof env[name] === 'function' ? env[name](...args) : undefined);
    return {
      // A view: a movie or a cinema. Back returns here.
      back() { run('back'); },
      open(changes) { run('leaving'); store.go({byTime:false, ...changes}, {push:true}); run('opened'); },
      // A filter, the clock or the day: the address is replaced, the view stays.
      set(changes) { store.go(changes); run('settled'); },
      // Each family toggles independently. A room refines only the Big seats family.
      seats(choice, tier) {
        const choices = seatChoices(store.state.experience);
        const family = U.SEAT_ROOMS[choice] || choice;
        if (tier === 'room') choices.set(family, choices.get(family) === choice ? family : choice);
        else if (choices.has(family)) choices.delete(family);
        else choices.set(family, choice);
        store.go({format:'', experience:[...choices.values()].join(',')});
        run('settled');
      },
      sort(sort) { if (sort !== store.state.sort) { store.chooseSort(sort); run('settled'); } },
      area(id) {
        const area = AREAS.find(item => item.id === id);
        if (!area) return;
        store.setUi({whereStatus:''});
        store.setOrigin(areaOrigin(area));
        run('originSet');
      },
      point(lng, lat, name) {
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
        store.setUi({whereStatus:'', picking:false});
        store.setOrigin({kind:'point', id:'', name, lng, lat});
        run('originSet');
      },
      clearOrigin() { store.setOrigin(null); run('originCleared'); },
      locate() { run('locate'); },
      pick() { run('pick'); },
      fold(key) {
        const expanded = new Set(store.ui.expanded);
        if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
        store.setUi({expanded});
      },
      trailer(id) { store.setUi({trailer:id}); run('trailerStarted'); },
      day(day) { run('day', day); },
      reload() { run('reload'); },
    };
  }

  // Bali time (WITA, UTC+8, no daylight saving).
  function baliNow(now = Date.now()) {
    const day = new Date(now + 8 * 3600e3);
    return {date:day.toISOString().slice(0, 10), minutes:day.getUTCHours() * 60 + day.getUTCMinutes()};
  }
  // "Showing from": the time set in the link, or now in Bali. A set time already gone today counts as now (a link
  // shared this morning opens on what is still to come). For tomorrow's early listings it is the opening, and for
  // an older day's listings, the end of that day (everything has started).
  function clockFor(setAt, listingDate, now = Date.now()) {
    const today = baliNow(now);
    const isToday = listingDate === today.date, isPast = listingDate < today.date;
    const at = isToday && setAt !== null && setAt < today.minutes ? null : setAt;
    const minutes = at !== null ? at : isToday ? today.minutes : isPast ? 24 * 60 - 1 : CLOCK.min;
    return {
      minutes, label:hhmm(minutes), live:at === null && isToday, set:at !== null, isToday, isPast,
      ms:Date.parse(`${listingDate}T${hhmm(minutes)}:00+08:00`) + (at === null && isPast ? 59999 : 0),
      // What has started: real time, never the clock. Early listings have nothing started.
      now:listingDate > today.date ? null : now,
    };
  }
  // Straight-line distance in km between a cinema's [lng, lat] and a starting point.
  function distanceKm([lng, lat], origin) {
    const r = Math.PI / 180;
    const a = Math.sin((origin.lat - lat) * r / 2) ** 2 + Math.cos(lat * r) * Math.cos(origin.lat * r) * Math.sin((origin.lng - lng) * r / 2) ** 2;
    return 12742.0176 * Math.asin(Math.sqrt(a));
  }

  const api = {AREAS, EXPERIENCES, SORTS, DEFAULT_SORT, CLOCK, KEYS, seatChoices, normalizeExperience, hhmm, parseClock, readState, writeHref,
    ownParamsIn, createStore, createActions, baliNow, clockFor, distanceKm, areaOrigin};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CinemaIsland = api;
})(typeof window !== 'undefined' ? window : globalThis);
