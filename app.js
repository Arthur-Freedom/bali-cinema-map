'use strict';
// The page: loads the listings, keeps the sheet in step with the address (island-state.js), draws it from the
// views (island-views.js) and hands the map its pins (island-map.js). Listings render first; the map library
// loads only after they are on screen, and the page works without it.
(() => {
  const S = window.CinemaIsland, V = window.CinemaViews, U = window.CinemaShowtimes;
  const $ = id => document.getElementById(id);
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior = () => (reduceMotion() ? 'instant' : 'smooth');
  const wide = () => matchMedia('(min-width: 960px)').matches;
  const MAPLIBRE = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js';
  const MAPLIBRE_CSS = './vendor/maplibre-gl-4.7.1.css';
  const RESULT_PEEK = 96; // enough of the first result to read its cinema and time
  const PORTHOLE_COVER = 172; // the porthole and the context bar cover the top of a phone's screen
  const TICK = 30000;

  const data = {today:null, nextDay:null, cinemas:[], byId:new Map()};
  let loaded = false, failed = false, dayProblem = '', preview = null, dayTicket = 0, mapRequested = false;
  const broken = new Set(); // stills that failed once are not asked for again this visit
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; } // blocked storage: remember nothing

  const store = S.createStore({location:window.location, history:window.history, storage, onChange:render});
  const picker = $('location-picker'), locationBtn = $('location-btn');
  function drawPicker() { patch(picker, [V.wherePrompt(ctx(), true)]); }
  locationBtn.addEventListener('click', () => {
    if (store.state.origin) picker.showPopover();
    else locate();
  });
  picker.addEventListener('beforetoggle', event => { if (event.newState === 'open') drawPicker(); });
  function locationChanged(key) {
    ++locationRequest;
    picker.hidePopover();
    focusKey(key, locationBtn);
  }
  const act = S.createActions(store, {
    leaving:() => {
      const scroll = wide() ? $('sheet').scrollTop : window.scrollY;
      history.replaceState({...history.state, scroll}, '', location.href);
    },
    back:() => history.back(),
    opened:() => { closeMapIfOpen(); toTop(); focusTitle(); },
    settled:keepResultsInView,
    originSet:() => locationChanged('change-origin'),
    originCleared:() => locationChanged(store.state.sort === 'distance' ? 'locate' : 'back'),
    locate,
    trailerStarted:() => requestAnimationFrame(() => document.querySelector('.trailer.playing iframe')?.focus()),
    day:day => showDay(day, {focus:true}),
    reload:retry,
  });
  // A home preview leaves the filters, scroll position and movie links in place.
  act.preview = (title, player) => {
    const dialog = $('preview');
    $('preview-title').textContent = title;
    const video = create(player);
    dialog.onclose = () => { video.remove(); dialog.onclose = null; };
    dialog.append(video);
    dialog.showModal();
  };
  const hrefFor = state => S.writeHref(window.location.href, state);
  function ctx() {
    return {previous:store.previous, state:preview === null ? store.state : {...store.state, at:preview}, ui:{...store.ui, dayProblem}, data, now:Date.now(), act, hrefFor};
  }

  // ---------- drawing the views' tree into the page ----------
  // Keyed elements (data-key) are reused, so focus, a rail's scroll position and a playing trailer survive a redraw.
  const SVG = 'http://www.w3.org/2000/svg';
  const keyOf = node => (node.nodeType === 1 ? node.getAttribute('data-key') || node.getAttribute('data-keep') : null);
  function setProps(element, props) {
    const wanted = new Set();
    for (const [name, value] of Object.entries(props)) {
      if (name === 'ns' || name === 'value') continue;
      if (name.startsWith('on')) { element[name] = value; continue; }
      if (value === false || value === null || value === undefined) continue;
      wanted.add(name);
      const text = value === true ? '' : String(value);
      if (element.getAttribute(name) !== text) element.setAttribute(name, text);
    }
    for (const {name} of [...element.attributes]) if (!wanted.has(name)) element.removeAttribute(name);
  }
  function create(node) {
    const element = node.props.ns === 'svg' ? document.createElementNS(SVG, node.tag) : document.createElement(node.tag);
    setProps(element, node.props);
    patch(element, node.children);
    if ('value' in node.props) element.value = node.props.value;
    return element;
  }
  function build(node, old, keyed) {
    if (typeof node === 'string') {
      if (old?.nodeType !== 3) return document.createTextNode(node);
      if (old.nodeValue !== node) old.nodeValue = node;
      return old;
    }
    const keep = node.props['data-keep'];
    if (keep && broken.has(keep)) return null;
    const key = node.props['data-key'] || keep;
    const element = key ? keyed.get(key) : old;
    if (key) keyed.delete(key);
    if (element && keep && element.localName === node.tag) return element; // an image or player: never reloaded
    if (!element || element.nodeType !== 1 || element.localName !== node.tag || (!key && keyOf(element))) return create(node);
    setProps(element, node.props);
    patch(element, node.children);
    if ('value' in node.props && element.value !== node.props.value) element.value = node.props.value;
    return element;
  }
  function patch(parent, nodes) {
    const old = [...parent.childNodes];
    const keyed = new Map(old.map(node => [keyOf(node), node]).filter(([key]) => key));
    const used = new Set();
    const next = nodes.map((node, i) => {
      const built = build(node, used.has(old[i]) ? null : old[i], keyed);
      if (built) used.add(built);
      return built;
    }).filter(Boolean);
    next.forEach((node, i) => { if (parent.childNodes[i] !== node) parent.insertBefore(node, parent.childNodes[i] || null); });
    while (parent.childNodes.length > next.length) parent.lastChild.remove();
  }
  document.addEventListener('error', event => { const keep = event.target?.getAttribute?.('data-keep'); if (keep) broken.add(keep); }, true);

  // ---------- one render: the sheet, the clock, the day switch, the context bar and the pins ----------
  function render() {
    if (!loaded) return;
    const c = ctx();
    const focused = document.activeElement?.closest?.('#view [data-key]')?.getAttribute('data-key');
    patch($('view'), failed ? V.renderFailure(c) : V.renderView(c));
    const label = c.ui.whereStatus.startsWith('Finding your location…') ? 'Locating…' : c.state.origin ? (c.state.origin.kind === 'area' ? c.state.origin.name : 'My location') : 'Use my location';
    locationBtn.querySelector('span').textContent = label;
    locationBtn.setAttribute('aria-label', c.state.origin ? 'Change location, ' + label : label);
    if (picker.matches(':popover-open')) drawPicker();
    patch($('honest'), failed ? [] : V.renderFooter(c));
    if (!failed && $('room-guide').open && lastGuide !== V.model(c).listing) renderGuide();
    hideTip();
    if (focused && (!document.activeElement || document.activeElement === document.body)) focusKey(focused);
    // Without the cinema list the map has nothing to show: say so, instead of "Loading map…" for ever.
    if (failed) { $('when').hidden = true; $('map-notice').textContent = 'The map needs the cinema list.'; return; }
    renderClock(c); renderDaySwitch(c);
    const line = V.contextLine(c);
    $('context-what').textContent = line.what;
    $('context-detail').textContent = line.detail;
    // The bar under the small map repeats the page's own way back, named for where it goes.
    const back = $('view').querySelector('a.back');
    $('context-back').hidden = !back;
    if (back) $('context-back').setAttribute('aria-label', back.textContent.replace(/^←\s*/, ''));
    document.title = V.pageTitle(c);
    window.CinemaMap?.update();
  }
  function renderClock(c) {
    const m = V.model(c);
    $('when').hidden = !m.listing || m.clock.isPast;
    if ($('when').hidden) return;
    const input = $('clock');
    const value = Math.min(S.CLOCK.max, Math.max(S.CLOCK.min, Math.round(m.clock.minutes / S.CLOCK.step) * S.CLOCK.step));
    if (preview === null) input.value = String(value);
    input.style.setProperty('--fill', `${(((Number(input.value) - S.CLOCK.min) / (S.CLOCK.max - S.CLOCK.min)) * 100).toFixed(1)}%`);
    input.setAttribute('aria-valuetext', m.clock.live ? `now, ${m.clock.label}` : m.clock.label);
    $('clock-out').textContent = m.clock.label;
    $('clock-live').hidden = !m.clock.live;
    $('clock-now').hidden = !m.clock.set;
    $('clock-now').textContent = m.clock.isToday ? 'Back to now' : 'From the first show';
  }
  const offerNow = () => (data.today ? U.nextDayInfo(data.today, S.baliNow().date) : null);
  function renderDaySwitch(c) {
    const offer = offerNow();
    $('day-switch').hidden = !offer;
    if (!offer) return;
    const early = V.model(c).early;
    $('day-today').textContent = U.dayLabel(data.today.date, S.baliNow().date);
    $('day-tomorrow').textContent = offer.label;
    $('day-today').setAttribute('aria-pressed', String(!early));
    $('day-tomorrow').setAttribute('aria-pressed', String(early));
  }

  // ---------- focus and scrolling ----------
  function focusKey(key, fallback) {
    const element = document.querySelector(`#view [data-key="${CSS.escape(key)}"]`) || fallback;
    if (element) element.focus({preventScroll:true}); else focusTitle();
  }
  function focusTitle() { $('view-title')?.focus({preventScroll:true}); }
  // A new view starts at its top: on phones the whole page (the map shows its cinemas above the sheet).
  function toTop() {
    if (wide()) $('sheet').scrollTo({top:0, behavior:'instant'});
    else window.scrollTo({top:0, behavior:'instant'});
  }
  // After a filter or sort the page never jumps to the top. If the first result is no longer on screen, the
  // controls move to the top of what you can see (under the porthole on phones), with the first rows below.
  function keepResultsInView() {
    const controls = document.querySelector('#view .controls');
    const first = document.querySelector('#comparison-rows > li, #cinema-rows > li.cine');
    if (!controls || !first) return;
    const sheet = $('sheet').getBoundingClientRect();
    const top = wide() ? sheet.top + 70 : PORTHOLE_COVER;
    const bottom = wide() ? sheet.bottom : innerHeight;
    if (controls.getBoundingClientRect().top >= top && first.getBoundingClientRect().top + RESULT_PEEK <= bottom) return;
    controls.scrollIntoView({block:'start', behavior:behavior()});
  }
  function closeMapIfOpen() { if (window.CinemaMap?.isOpen()) window.CinemaMap.close(); }

  // ---------- a starting point ----------
  let locationRequest = 0;
  function locate() {
    const request = ++locationRequest;
    if (!navigator.geolocation) { picker.showPopover(); store.setUi({whereStatus:'Location is unavailable here. Choose an area instead.'}); return; }
    store.setUi({whereStatus:'Finding your location… Allow location access if your browser asks.'});
    navigator.geolocation.getCurrentPosition(position => {
      if (request !== locationRequest) return;
      const approximate = position.coords.accuracy > 1000;
      act.point(position.coords.longitude, position.coords.latitude, approximate ? 'your approximate location' : 'your location');
    }, error => {
      if (request !== locationRequest) return;
      const reason = error.code === 1 ? 'Location access is off or blocked.' : error.code === 3 ? 'Finding your location took too long.' : 'Your location is unavailable.';
      store.setUi({whereStatus:`${reason} Check location permissions for this site or choose an area.`});
      if (!picker.matches(':popover-open')) picker.showPopover();
    }, {enableHighAccuracy:false, timeout:15000, maximumAge:60000});
  }
  // Reuse the readable, offline Settings entries for the inline definitions and hover hints.
  const rooms = data.rooms = new Map();
  for (const entry of $('room-list').children) {
    const name = entry.querySelector('span').textContent;
    const room = U.roomKind(name);
    // Only explicitly labelled examples have no cinema ID.
    const photos = new Map();
    for (const a of entry.querySelectorAll('a')) {
      const label = a.closest('.room-photos') ? 'Photo · ' + a.textContent : a.textContent;
      photos.set(a.dataset.cinema, {href:a.href, label});
    }
    rooms.set(name, {name, kind:room.kind, description:entry.querySelector('p').textContent, photos, entry});
    const find = document.createElement('button');
    find.className = 'link-btn';
    find.textContent = 'Find ' + name + ' across Bali ›';
    find.onclick = () => {
      $('settings-menu').hidePopover();
      act.open({format:name, experience:'', movie:'', cinema:''});
    };
    entry.append(find);
  }
  let lastGuide;
  function renderGuide() {
    lastGuide = V.model(ctx()).listing;
    const term = $('room-search').value.trim().toLowerCase();
    const listed = new Set(lastGuide?.screenings.map(s => U.roomKind(s.format).name));
    let count = 0;
    for (const {entry, name, kind} of rooms.values()) {
      const words = [entry.textContent, entry.dataset.alias, U.SEAT_KINDS[kind]].join(' ');
      entry.hidden = !words.toLowerCase().includes(term);
      // A cinema search narrows the photo grid. A format search still shows all branches.
      const links = [...entry.querySelectorAll('.room-photos a')];
      const matches = term.length >= 3 ? links.filter(a => a.textContent.toLowerCase().includes(term)) : [];
      for (const a of links) a.hidden = matches.length > 0 && !matches.includes(a);
      if (matches.length === 1) entry.open = true;
      entry.querySelector('button').hidden = !listed.has(name);
      if (!entry.hidden) count++;
    }
    $('no-room').hidden = count > 0;
    if (count === 1) $('room-list').querySelector('details:not([hidden])').open = true;
  }
  // The shortcut opens the existing guide without bringing up a phone keyboard.
  $('view').addEventListener('click', event => {
    if (!event.target.closest('.guide-link')) return;
    const guide = $('room-guide');
    $('room-search').value = '';
    guide.open = true;
    renderGuide();
    requestAnimationFrame(() => {
      $('settings-menu').scrollTop = guide.offsetTop - $('settings-menu').querySelector('.settings-heading').offsetHeight;
      guide.querySelector('summary').focus({preventScroll:true});
    });
  });
  $('room-search').addEventListener('input', renderGuide);
  $('room-guide').addEventListener('toggle', () => { if ($('room-guide').open) renderGuide(); });

  // The seat hints use the very same definitions as the searchable guide.
  const tip = $('room-tip');
  function hideTip() {
    if (tip.matches(':popover-open')) tip.hidePopover();
    document.querySelector('[aria-describedby="room-tip"]')?.removeAttribute('aria-describedby');
  }
  function showTip(event) {
    const target = event.target.closest('[data-help]');
    if (!target || event.pointerType === 'touch' || (event.type === 'focusin' && !target.matches(':focus-visible'))) return;
    hideTip();
    const entries = [...rooms.values()].filter(e => e.kind === target.dataset.help);
    patch(tip, entries.map(e => V.h('p', {}, V.h('strong', {}, e.name + ' · '), e.description)));
    target.setAttribute('aria-describedby', 'room-tip');
    tip.showPopover();
    positionPopup(tip, target);
  }
  function positionPopup(box, target) {
    const rect = target.getBoundingClientRect();
    box.style.left = Math.max(6, Math.min(innerWidth - box.offsetWidth - 6, rect.left)) + 'px';
    const top = rect.bottom + 5;
    box.style.top = (top + box.offsetHeight <= innerHeight ? top : Math.max(6, rect.top - box.offsetHeight - 5)) + 'px';
  }
  for (const type of ['pointerover','focusin']) $('view').addEventListener(type, showTip);
  for (const type of ['pointerout','focusout']) $('view').addEventListener(type, event => {
    if (event.target.closest('[data-help]') && !event.target.closest('[data-help]').contains(event.relatedTarget)) hideTip();
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hideTip(); });
  document.addEventListener('toggle', event => {
    if (event.newState === 'open' && event.target.id === 'big-rooms') positionPopup(event.target, $('view').querySelector('.chain-trigger'));
  }, true);

  // ---------- the listings ----------
  // index.html starts the cinema and schedule downloads; each is used once, then requests are fresh.
  const earlyRequests = window.cinemaRequests || {};
  function takeEarlyRequest(name, fallback) {
    const request = earlyRequests[name];
    earlyRequests[name] = null;
    return request || fallback();
  }
  // Settings' footer: when the listings were last refreshed, next to when the locations were checked.
  function listingsRefreshedText(refreshedAt) {
    const time = V.baliTimestamp(refreshedAt);
    return `Listings refreshed ${`${time} WITA`.replaceAll(' ', ' ')}`; // the time never breaks across lines
  }
  async function loadCinemas() {
    try {
      const response = await takeEarlyRequest('cinemas', () => fetch('./cinemas.json'));
      if (!response.ok) throw new Error(`Cinema locations: HTTP ${response.status}`);
      const json = await response.json();
      if (!Array.isArray(json.cinemas) || !json.cinemas.length) throw new Error('Invalid cinema locations');
      data.cinemas = json.cinemas;
      data.byId = new Map(json.cinemas.map(cinema => [cinema.id, cinema]));
      failed = false;
      return true;
    } catch (error) {
      console.error('Cinema data could not load:', error);
      failed = true;
      return false;
    }
  }
  async function loadMovies({since} = {}) {
    try {
      const response = await (since ? fetch(`./showtimes.json?refresh=${Date.now()}`, {cache:'no-store'})
        : takeEarlyRequest('showtimes', () => fetch('./showtimes.json', {cache:'no-store'})));
      if (!response.ok) throw new Error('Movie listings unavailable');
      const json = await response.json();
      if (!Array.isArray(json.movies) || !json.movies.length || !Array.isArray(json.screenings)) throw new Error('Invalid movie listings');
      if (since && (!Number.isFinite(Date.parse(json.refreshedAt)) || Date.parse(json.refreshedAt) < Date.parse(since))) throw new Error('Waiting for the published snapshot');
      if (!data.cinemas.length) throw new Error('Cinema locations are still loading');
      data.today = json;
      data.nextDay = null; // a newer snapshot may announce different early listings
      if (Number.isFinite(Date.parse(json.refreshedAt))) { $('listings-refreshed').textContent = ` · ${listingsRefreshedText(json.refreshedAt)}`; $('listings-refreshed').hidden = false; }
      window.CinemaMovieAlerts?.update(json);
      await showDay(store.state.day, {restore:true});
      return {refreshedAt:json.refreshedAt};
    } catch (error) {
      if (since || data.today) throw error;
      console.error('Movie listings could not load:', error);
      render(); // every cinema still listed, with the source listing and a retry
      return null;
    }
  }
  window.CinemaData = Object.freeze({reload:loadMovies});

  // Tomorrow's early listings download only when someone asks for them, and only for the announced day.
  let nextRequest = null;
  function loadNextListing(offer) {
    if (data.nextDay?.date === offer.date) return Promise.resolve(data.nextDay);
    nextRequest ||= fetch('./showtimes-next.json', {cache:'no-store'})
      .then(response => { if (!response.ok) throw new Error('Early listings unavailable'); return response.json(); })
      .then(json => { if (!U.isNextListing(json, offer)) throw new Error('Early listings are not for the announced day'); data.nextDay = json; return json; })
      .finally(() => { nextRequest = null; });
    return nextRequest;
  }
  // The URL names a Bali calendar day. Either file can supply Today.
  const baseDay = () => offerNow()?.label === 'Today' ? 'yesterday' : 'today';
  async function showDay(day, {focus = false, restore = false} = {}) {
    const ticket = ++dayTicket;
    const offer = offerNow();
    const next = offer?.label.toLowerCase();
    if (restore && day === 'tomorrow' && next === 'today') day = 'today';
    if (offer && day === next) {
      try { await loadNextListing(offer); } catch (error) {
        if (ticket !== dayTicket) return;
        console.error('Early listings could not load:', error);
        dayProblem = `${offer.label}’s early listings could not load; showing ${U.dayLabel(data.today.date, S.baliNow().date).toLowerCase()}’s listings.`;
        store.go({day:baseDay()});
        if (focus) focusTitle();
        return;
      }
    }
    if (ticket !== dayTicket) return;
    dayProblem = '';
    const selected = offer && day === next ? next : baseDay();
    store.go(selected === store.state.day ? {} : {day:selected, at:restore ? store.state.at : null});
    if (focus) { toTop(); focusTitle(); }
  }
  async function retry() {
    if (failed) { await start(); return; }
    await loadMovies().catch(error => console.error('Movie listings could not load:', error));
  }
  async function start() {
    if (!(await loadCinemas())) { loaded = true; render(); return; }
    loaded = true;
    await loadMovies();
    showStills();
    requestMap();
  }

  // ---------- the map: after the listings are on screen ----------
  function requestMap() {
    if (mapRequested) return;
    mapRequested = true;
    $('map-notice').textContent = 'Loading map…';
    window.CinemaMap.init({
      cinemas:() => data.cinemas,
      cinema:id => data.byId.get(id),
      pins:isWide => V.pinModel(ctx(), {wide:isWide}),
      cameraIds:() => V.cameraIds(ctx()),
      origin:() => store.state.origin,
      selected:() => store.state.cinema || null,
      onSelect:id => act.open({cinema:id}),
    });
    window.CinemaMap.update();
    // MapLibre (171 kB) and its stylesheet are asked for once the listings have painted: the list never waits for the map.
    requestAnimationFrame(() => setTimeout(() => {
      // MapLibre's stylesheet goes before the site's, so the site's rules win wherever both style the map.
      Promise.all([load('link', {rel:'stylesheet', href:MAPLIBRE_CSS}, document.querySelector('link[rel="stylesheet"]')), load('script', {src:MAPLIBRE})])
        .then(() => window.CinemaMap.start())
        .catch(error => { console.error('The map library could not load:', error); window.CinemaMap.fail(); });
    }));
  }
  function load(tag, attributes, before = null) {
    return new Promise((resolve, reject) => {
      const element = Object.assign(document.createElement(tag), attributes);
      element.addEventListener('load', resolve);
      element.addEventListener('error', () => reject(new Error(`${attributes.src || attributes.href} did not load`)));
      document.head.insertBefore(element, before);
    });
  }

  // ---------- events ----------
  $('clock').addEventListener('input', event => { preview = Number(event.currentTarget.value); render(); });
  $('clock').addEventListener('change', event => { preview = null; store.go({at:Number(event.currentTarget.value)}); });
  $('clock-now').addEventListener('click', () => { preview = null; store.go({at:null}); $('clock').focus(); });
  $('context-back').addEventListener('click', () => $('view').querySelector('a.back')?.click());
  $('day-today').addEventListener('click', () => showDay(baseDay()));
  $('day-tomorrow').addEventListener('click', () => showDay(offerNow()?.label.toLowerCase()));
  window.addEventListener('popstate', () => {
    if (window.CinemaMap?.handleHistory()) return;
    ++dayTicket;
    preview = null;
    store.restore();
    const scroll = history.state?.scroll || 0;
    if (wide()) $('sheet').scrollTop = scroll;
    else window.scrollTo({top:scroll, behavior:'instant'});
    focusTitle();
    if (data.today) showDay(store.state.day, {restore:true});
  });
  // A new-movie notice opens that movie on today's listings, with the filters cleared.
  window.addEventListener('cinema:choose-movie', event => {
    if (!data.today?.movies.some(movie => movie.id === event.detail)) return;
    ++dayTicket;
    dayProblem = '';
    act.open({movie:event.detail, cinema:'', day:'today', experience:'', format:'', language:''});
  });
  // Keep "next" times and the struck-through started sessions current, without moving a keyboard user.
  let calendarDate = S.baliNow().date;
  function tick() {
    if (!loaded || document.hidden || preview !== null) return;
    const date = S.baliNow().date;
    if (date !== calendarDate && data.today) {
      calendarDate = date;
      showDay('today');
      return;
    }
    if ($('view').contains(document.activeElement) && document.activeElement !== $('view-title')) return;
    render();
  }
  setInterval(tick, TICK);
  document.addEventListener('visibilitychange', tick);
  // Trailer stills: asked for once the listings have painted, never on the first paint, and before MapLibre, so
  // they land early. Waiting for the load event made each still the page's largest paint at 3.2 s on a slow phone.
  function showStills() {
    requestAnimationFrame(() => setTimeout(() => store.setUi({stills:true})));
  }
  start();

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
