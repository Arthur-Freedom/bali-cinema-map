'use strict';
// The island map. A sea-ink and sand basemap (OpenFreeMap's Positron, restyled), pins that say what you can see
// there next, and the phone's one-scroll page: the sheet slides over the map, which shrinks to a porthole that
// follows the cinema you are reading. The map takes gestures, the sheet scrolls the page.
// MapLibre arrives after the first paint (app.js loads it); the list never waits for it.
(function (root) {
  const PIN = 34; // pins stay 34 px: a wider tap ring sent taps to the neighbouring pin where they cluster
  const PORTHOLE = 128;
  // Sea-ink water, sand land, quiet roads; no boundaries, shields, railways or icons (so no sprite download).
  const prepared = typeof ISLAND_STYLE_BUILT !== 'undefined';
  function restyle(style) {
    if (prepared) return style;
    const SEA = '#0f3a45', SAND = '#f1e4c8';
    const PAINT = {
      background:{'background-color':SAND}, park:{'fill-color':'#e3dfbb'}, water:{'fill-color':SEA},
      landcover_wood:{'fill-color':'#e1d9b4'}, landuse_residential:{'fill-color':'#ecdcba'}, waterway:{'line-color':'#2f6672'},
      building:{'fill-color':'#e7d4ae', 'fill-outline-color':'#d9c294'}, 'aeroway-area':{'fill-color':'#ede0c2'},
      'aeroway-runway':{'line-color':'#f8eed9'}, 'aeroway-runway-casing':{'line-color':'#e2d2ae'}, 'aeroway-taxiway':{'line-color':'#e2d2ae'},
      road_area_pier:{'fill-color':SAND}, road_pier:{'line-color':SAND}, highway_path:{'line-color':'#e9d8b5'},
      highway_minor:{'line-color':'#e6d2a9'}, highway_major_casing:{'line-color':'#dcc192'}, highway_major_inner:{'line-color':'#fbf1dc'},
      highway_major_subtle:{'line-color':'#e0c99c'}, highway_motorway_casing:{'line-color':'#d9bd8a'}, highway_motorway_inner:{'line-color':'#f6e2b8'},
      highway_motorway_subtle:{'line-color':'#e6cfa1'}, highway_motorway_bridge_casing:{'line-color':'#d9bd8a'}, highway_motorway_bridge_inner:{'line-color':'#f6e2b8'},
      tunnel_motorway_casing:{'line-color':'#dcc192'}, tunnel_motorway_inner:{'line-color':SAND},
    };
    const next = JSON.parse(JSON.stringify(style));
    delete next.sprite;
    delete next.sources.ne2_shaded;
    next.layers = next.layers.filter(layer => layer.source !== 'ne2_shaded'
      && !/^(boundary|highway-shield|road_shield|railway|label_country|label_state)/.test(layer.id));
    for (const layer of next.layers) {
      layer.paint = {...layer.paint, ...PAINT[layer.id]};
      if (layer.layout) delete layer.layout['icon-image'];
      if (layer.type !== 'symbol') continue;
      const water = /^water/.test(layer.id);
      Object.assign(layer.paint, {'text-color':water ? '#8db6bf' : /^label_(city|town)/.test(layer.id) ? '#3a2e20' : '#76654c',
        'text-halo-color':water ? SEA : SAND, 'text-halo-width':1.2, 'text-halo-blur':0});
    }
    return next;
  }
  // Pins never cover each other: crowded ones (six cinemas within 3 km in Kuta) step aside, each pulled back
  // towards its true spot. Returns the drawn spot for every point, in the same order.
  function spreadPins(points, size = PIN, gap = 3) {
    const spots = points.map(point => ({...point}));
    for (let round = 0; round < 40; round++) {
      let overlap = false;
      // The pull comes first, so every round ends with the pins apart.
      spots.forEach((spot, i) => { spot.x += (points[i].x - spot.x) * 0.06; spot.y += (points[i].y - spot.y) * 0.06; });
      for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
        const a = spots[i], b = spots[j];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= size + gap) continue;
        overlap = true;
        if (d < 0.01) { dx = 1; dy = 0.3; d = Math.hypot(dx, dy); }
        const push = (size + gap - d) / 2;
        a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
      }
      if (!overlap) break;
    }
    return spots;
  }
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // Each pin's label goes right, left, above or below it, wherever it covers no other pin or label; ranked first
  // (the focused pin, then the soonest) wins. A label with no free spot is hidden: the list carries everything.
  function placeTags(spots, sizes, {width, top, bottom, blocked = []}) {
    const placed = [...blocked], result = new Map();
    const pins = spots.map(spot => ({id:spot.id, x:spot.x - PIN / 2, y:spot.y - PIN / 2, w:PIN, h:PIN}));
    for (const spot of spots) {
      const size = sizes.get(spot.id);
      if (!size) continue;
      const {w, h} = size;
      const options = [[spot.x + 21, spot.y - h / 2], [spot.x - 21 - w, spot.y - h / 2], [spot.x - w / 2, spot.y - 21 - h], [spot.x - w / 2, spot.y + 21]];
      const free = spot.y > top && spot.y < bottom ? options.map(([x, y]) => ({x, y, w, h}))
        .find(r => r.x >= 4 && r.x + w <= width - 4 && r.y >= top && r.y + h <= bottom
          && !placed.some(other => overlap(other, r)) && !pins.some(pin => pin.id !== spot.id && overlap(pin, r))) : null;
      if (free) placed.push(free);
      result.set(spot.id, free || null);
    }
    return result;
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = {restyle, spreadPins, placeTags, PIN, PORTHOLE}; return; }

  // ---------- in the page ----------
  const $ = id => document.getElementById(id);
  const body = document.body;
  const wide = () => matchMedia('(min-width: 960px)').matches;
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isOpen = () => body.classList.contains('map-open');
  let options = null, map = null, ready = false, porthole = false, focusId = null, hoverId = null, lastCamera = '';
  let failedOnce = false, timer = 0, credits, manual = false;
  const pinEls = new Map(), tagEls = new Map(), tagSize = new Map();
  let leaders = null, originEl = null, originTag = null, pins = new Map();

  // Match the CSS height on both the island and the compact cinema page.
  const stageHeight = () => $('map').offsetHeight;
  function band() {
    if (wide() || isOpen()) return {top:wide() ? 0 : 64, bottom:innerHeight};
    return {top:porthole ? 6 : 64, bottom:Math.max(PORTHOLE, stageHeight() - scrollY) - 4};
  }
  function padding() {
    if (wide()) { const panel = $('sheet').getBoundingClientRect(); return {top:70, bottom:50, left:Math.round(panel.right) + 50, right:150}; }
    if (isOpen()) return {top:80, bottom:90, left:40, right:90};
    return {top:82, bottom:80, left:30, right:70};
  }
  function bounds(ids) {
    const box = new maplibregl.LngLatBounds();
    ids.forEach(id => box.extend(options.cinema(id).coordinates));
    return box;
  }

  function init(config) {
    options = config;
    addEventListener('scroll', onScroll, {passive:true});
    let wasWide = wide();
    new ResizeObserver(() => {
      map?.resize();
      if (wide() && isOpen()) closeMap();
      wheelMode();
      syncScroll();
      if (wasWide !== wide()) {
        wasWide = wide();
        if (map) setCredits();
        update(false); // Phone labels omit movie titles. Refit just once, without animating.
      }
      camera(true, false);
      // Resizing clears WebGL after the frame callbacks have run. Draw the fitted map
      // and its pins now, before the browser composites an empty frame.
      map?.redraw();
      flushOverlay();
    }).observe($('map'));
    addEventListener('keydown', event => { if (event.key === 'Escape' && isOpen()) closeMap(); });
    $('explore').addEventListener('click', () => openMap());
    $('close-map').addEventListener('click', () => closeMap());
    $('retry-map').addEventListener('click', () => { $('retry-map').hidden = true; failedOnce = false; start(); });
    $('to-map').addEventListener('click', () => window.scrollTo({top:0, behavior:reduceMotion() ? 'instant' : 'smooth'}));
    if (history.state?.explore) openMap(true);
    onScroll();
  }
  // MapLibre is here: draw the island, already fitted to the cinemas (a fixed start zoom fetched tiles twice).
  async function start() {
    if (map || !window.maplibregl) { if (!window.maplibregl) fail(); return; }
    let style;
    try {
      // Deploy prepares the smaller style once. A plain checkout still runs without a build.
      const response = await fetch(prepared ? './vendor/island.json' : './vendor/positron.json');
      if (!response.ok) throw new Error(`Basemap style: ${response.status}`);
      style = restyle(await response.json());
    } catch (error) { console.error('The island basemap could not load:', error); fail(); return; }
    try {
      map = new maplibregl.Map({container:'map', style, bounds:bounds(options.cameraIds()), fitBoundsOptions:{padding:padding()}, minZoom:8, maxZoom:17,
        trackResize:false, attributionControl:false, dragRotate:false, pitchWithRotate:false});
    } catch (error) { console.error('Unable to start the island map:', error); fail(); return; }
    setCredits();
    map.touchZoomRotate.disableRotation();
    // Pin buttons share the gesture surface with the canvas, including multi-touch.
    // Keep wheel scrolling on the list page, but allow direct drag and pinch everywhere.
    map.getCanvasContainer().append($('pins'));
    wheelMode();
    map.on('move', event => {
      if (event.originalEvent) manual = true;
      queueOverlay();
    });
    map.on('error', () => { if (!ready) backup(); });
    // MapLibre can advance the camera inside its animation frame. Flush queued pins
    // on that render so a drag, pinch or wheel step never paints with the previous frame's positions.
    map.on('render', flushOverlay);
    map.once('load', () => {
      ready = true; clearTimeout(timer);
      $('map-notice').hidden = true;
      foldCredits();
      body.classList.add('map-ready');
      update(); camera(true, false);
    });
    timer = setTimeout(backup, 12000);
  }
  // The vector map failed or is slow: OpenStreetMap's raster tiles need no fonts or sprites. Then a plain answer.
  function backup() {
    if (ready || !map) return;
    if (failedOnce) { fail(); return; }
    failedOnce = true; clearTimeout(timer);
    map.setStyle({version:8, sources:{osm:{type:'raster', tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize:256, maxzoom:19,
      attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap ↗</a> contributors'}},
    layers:[{id:'osm', type:'raster', source:'osm'}]}, {diff:false});
    timer = setTimeout(fail, 12000);
  }
  function fail() {
    clearTimeout(timer);
    if (ready) return;
    $('stage').append($('pins'));
    map?.remove(); map = null; credits = null;
    $('map-notice').hidden = true;
    $('map-fallback').hidden = false;
    $('retry-map').hidden = !window.maplibregl;
    body.classList.add('map-failed');
  }
  function setCredits() {
    if (credits) map.removeControl(credits);
    credits = new maplibregl.AttributionControl({compact:!wide()});
    map.addControl(credits, wide() ? 'bottom-right' : 'bottom-left');
    foldCredits();
  }
  function foldCredits() {
    // The compact control must start closed even when installed after the map loaded.
    const control = document.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact');
    if (control) {
      control.open = false;
      control.classList.remove('maplibregl-compact-show');
    }
  }
  function wheelMode() {
    if (map) map.scrollZoom[wide() || isOpen() ? 'enable' : 'disable']();
  }

  // ---------- pins ----------
  function update(move = true) {
    if (!options) return;
    pins = options.pins(wide());
    if (!ready) return;
    if (!leaders) {
      leaders = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      leaders.setAttribute('class', 'leaders'); leaders.setAttribute('aria-hidden', 'true');
      leaders.append(document.createElementNS(leaders.namespaceURI, 'path'));
      $('pins').append(leaders);
    }
    const selected = options.selected();
    for (const cinema of options.cinemas()) {
      const info = pins.get(cinema.id);
      let pin = pinEls.get(cinema.id);
      if (!pin) {
        pin = document.createElement('button');
        pin.type = 'button'; pin.className = 'pin'; pin.textContent = cinema.number;
        pin.style.setProperty('--chain', `var(--${{XXI:'xxi', 'Cinépolis':'cinepolis'}[cinema.chain] || 'independent'})`);
        pin.addEventListener('click', event => {
          event.stopPropagation();
          leaveMap(() => options.onSelect(cinema.id));
        });
        pin.addEventListener('mouseenter', () => setFocus(cinema.id, 'hover'));
        pin.addEventListener('mouseleave', () => setFocus(null, 'hover'));
        pin.addEventListener('focus', () => { setFocus(cinema.id, 'hover'); if (porthole && pin.matches(':focus-visible')) window.scrollTo({top:0, behavior:'instant'}); });
        pin.addEventListener('blur', () => setFocus(null, 'hover'));
        const tag = document.createElement('div'); tag.className = 'tag'; tag.setAttribute('aria-hidden', 'true');
        pinEls.set(cinema.id, pin); tagEls.set(cinema.id, tag);
        $('pins').append(pin, tag);
      }
      pin.classList.toggle('on', info.on);
      pin.classList.toggle('off', !info.on && !info.plain && selected !== cinema.id);
      pin.setAttribute('aria-label', info.label);
      const tag = tagEls.get(cinema.id);
      tag.className = `tag${info.done ? ' done' : ''}`;
      tag.replaceChildren();
      if (info.on) {
        if (info.seat) tag.append(seatIcon());
        const time = document.createElement('b'); time.textContent = info.time;
        tag.append(time);
        if (info.sub) { const sub = document.createElement('small'); sub.textContent = info.sub; tag.append(sub); }
      }
      tag.hidden = !info.on;
    }
    renderOrigin();
    for (const [id, tag] of tagEls) tagSize.set(id, tag.hidden ? null : {w:tag.offsetWidth, h:tag.offsetHeight});
    paintFocus(); queueOverlay();
    if (move) camera(false);
  }
  function seatIcon() {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 16 16'); icon.setAttribute('class', 'seat');
    const path = document.createElementNS(icon.namespaceURI, 'path');
    path.setAttribute('d', 'M3 9V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v4h1v4h-2v-2H4v2H2V9h1zm2 0h6V5H5v4z'); path.setAttribute('fill', 'currentColor');
    icon.append(path);
    return icon;
  }
  function renderOrigin() {
    const origin = options.origin();
    if (!origin) { originEl?.remove(); originTag?.remove(); originEl = originTag = null; return; }
    if (!originEl) {
      originEl = document.createElement('span'); originEl.className = 'pin origin'; originEl.setAttribute('role', 'img');
      originTag = document.createElement('span'); originTag.className = 'tag origin-tag'; originTag.setAttribute('aria-hidden', 'true');
      $('pins').append(originEl, originTag);
    }
    originEl.setAttribute('aria-label', `Starting point: ${origin.name}`);
    originTag.textContent = origin.kind === 'area' ? `From ${origin.name}` : 'Your point';
  }
  let frame;
  function queueOverlay() {
    if (!frame) frame = requestAnimationFrame(placeOverlay);
  }
  function flushOverlay() {
    if (frame) { cancelAnimationFrame(frame); placeOverlay(); }
  }
  function placeOverlay() {
    frame = 0;
    if (!ready || !map) return;
    const anchors = options.cinemas().map(cinema => ({id:cinema.id, ...map.project(cinema.coordinates)}));
    const spots = spreadPins(anchors);
    let lines = '';
    spots.forEach((spot, i) => {
      pinEls.get(spot.id).style.transform = `translate(${spot.x}px, ${spot.y}px)`;
      const anchor = anchors[i];
      if (Math.hypot(spot.x - anchor.x, spot.y - anchor.y) > 6) {
        lines += `M${anchor.x} ${anchor.y}L${spot.x} ${spot.y}`;
      }
    });
    leaders.firstChild.setAttribute('d', lines);
    const blocked = [];
    const origin = options.origin();
    if (originEl && origin) {
      const point = map.project([origin.lng, origin.lat]);
      originEl.style.transform = `translate(${point.x}px, ${point.y}px)`;
      const rect = {x:point.x - originTag.offsetWidth / 2, y:point.y + 14, w:originTag.offsetWidth, h:originTag.offsetHeight};
      originTag.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
      blocked.push(rect);
    }
    const stage = $('stage').getBoundingClientRect();
    // Wide screens: the floating panel covers the map's left side, so no label goes under it.
    for (const element of [$('location-btn'), $('explore'), $('close-map'), document.querySelector('.maplibregl-ctrl-attrib'), wide() ? $('sheet') : null]) {
      if (!element || !element.getClientRects().length) continue; // offsetParent is null for the fixed panel
      const r = element.getBoundingClientRect();
      blocked.push({x:r.left - stage.left - 4, y:r.top - stage.top - 4, w:r.width + 8, h:r.height + 8});
    }
    const focus = activeFocus();
    const ranked = [...spots].sort((a, b) => (a.id === focus ? -Infinity : pins.get(a.id)?.done ? 1e15 : pins.get(a.id)?.start ?? 1e14)
      - (b.id === focus ? -Infinity : pins.get(b.id)?.done ? 1e15 : pins.get(b.id)?.start ?? 1e14));
    const {top, bottom} = band();
    const spotsFor = placeTags(ranked, tagSize, {width:$('stage').clientWidth, top, bottom, blocked});
    for (const [id, spot] of spotsFor) {
      const tag = tagEls.get(id);
      if (spot) { tag.style.transform = `translate(${spot.x}px, ${spot.y}px)`; tag.removeAttribute('data-hide'); } else tag.setAttribute('data-hide', '');
    }
  }
  const activeFocus = () => hoverId || options.selected() || focusId;
  function setFocus(id, source) {
    if (source === 'hover') hoverId = id; else focusId = id;
    paintFocus(); queueOverlay();
    if (source === 'scroll' && porthole) camera(false);
  }
  function paintFocus() {
    const id = activeFocus();
    for (const [key, pin] of pinEls) { pin.classList.toggle('focus', key === id); tagEls.get(key).classList.toggle('focus', key === id); }
    document.querySelectorAll('.cine[data-cinema]').forEach(row => row.classList.toggle('focus', (row.dataset.cinema === focusId && porthole && !wide()) || row.dataset.cinema === hoverId));
  }
  // Where the camera looks: the cinemas in view (one cinema, a movie's cinemas, the island) or, in the porthole,
  // the cinema you are reading.
  let savedView;
  function camera(force, animate = true) {
    if (!ready || !map) return;
    const duration = animate && !reduceMotion() ? 700 : 0;
    let key, run;
    if (porthole && !wide() && !isOpen()) {
      const id = options.selected() || focusId;
      const cinema = id && options.cinema(id);
      if (!cinema) return;
      key = `port:${id}`;
      if (manual && lastCamera.startsWith('fit:')) {
        savedView = {key:lastCamera, center:map.getCenter(), zoom:map.getZoom()};
      }
      run = () => map.easeTo({center:cinema.coordinates, zoom:13.4, offset:[0, (PORTHOLE - stageHeight()) / 2], duration, essential:true});
    } else {
      const ids = options.cameraIds();
      const origin = options.origin();
      key = `fit:${ids.join()}:${origin ? `${origin.lng},${origin.lat}` : ''}:${wide()}:${isOpen()}`;
      // The compact map is temporary. Give the visitor their own view back on the way up.
      const previous = savedView;
      savedView = null;
      run = () => {
        if (previous?.key === key) {
          manual = true;
          map.easeTo({center:previous.center, zoom:previous.zoom, duration, essential:true});
          return;
        }
        const box = bounds(ids);
        if (origin) box.extend([origin.lng, origin.lat]);
        map.fitBounds(box, {padding:padding(), maxZoom:ids.length === 1 && !origin ? 12.6 : 13.2, duration, essential:true});
      };
    }
    // Preserve a user's pan/zoom within the same view. Automatic framing follows size changes.
    if (key === lastCamera && (!force || manual)) return;
    manual = false;
    lastCamera = key; run();
  }

  // ---------- phones: one scroll; the map becomes a porthole ----------
  // Scrolling changes only the clip. Wait for momentum to settle before moving
  // the camera or laying out the labels again.
  let ticking = 0, settle;
  function onScroll() {
    if (!ticking) ticking = requestAnimationFrame(syncScroll);
  }
  function syncScroll() {
    if (ticking) cancelAnimationFrame(ticking);
    ticking = 0;
    clearTimeout(settle);
    const stage = $('stage');
    if (wide() || isOpen() || body.classList.contains('map-failed')) {
      stage.style.removeProperty('--scroll');
      setPorthole(false);
      return;
    }
    const limit = stageHeight() - PORTHOLE;
    const scroll = Math.min(limit, Math.max(0, scrollY));
    stage.style.setProperty('--scroll', scroll + 'px');
    setPorthole(scroll >= limit - 1);
    settle = setTimeout(() => {
      // Crossing the compact-map threshold while reading the filters is not a cinema choice.
      const row = porthole && [...document.querySelectorAll('.cine[data-cinema]')].find(item => {
        const r = item.getBoundingClientRect();
        return r.bottom > PORTHOLE + 108 && r.top < Math.min(innerHeight, PORTHOLE + 240);
      });
      if (row && row.dataset.cinema !== focusId) setFocus(row.dataset.cinema, 'scroll');
      else { camera(false); queueOverlay(); }
    }, 120);
  }
  function setPorthole(value) {
    if (value === porthole) return;
    porthole = value;
    if (!porthole) focusId = null;
    body.classList.toggle('porthole', porthole);
    $('context-bar').setAttribute('aria-hidden', String(!porthole));
    $('to-map').tabIndex = porthole ? 0 : -1;
    $('context-back').tabIndex = porthole ? 0 : -1;
    paintFocus();
  }

  // ---------- Explore map ----------
  // Explore owns one same-document history entry. Consume it before committing
  // a pin selection so that Back from the cinema returns directly to the list.
  let afterClose;
  function openMap(restoring = false) {
    if (isOpen() || (wide() && !restoring)) return;
    if (!restoring) history.pushState({...history.state, explore:true}, '', location.href);
    body.classList.add('map-open');
    $('explore').hidden = true; $('close-map').hidden = false;
    $('sheet').inert = true;
    $('close-map').focus({preventScroll:true});
  }
  function leaveMap(action) {
    if (!isOpen()) return action();
    if (afterClose) return;
    afterClose = action;
    history.back();
  }
  function closeMap() {
    leaveMap(() => {});
  }
  function handleHistory() {
    if (history.state?.explore) { openMap(true); return true; }
    if (!isOpen()) return false;
    body.classList.remove('map-open');
    $('explore').hidden = false; $('close-map').hidden = true;
    $('sheet').inert = false;
    $('explore').focus({preventScroll:true});
    const action = afterClose;
    afterClose = null;
    action?.();
    onScroll();
    return true;
  }
  root.CinemaMap = {init, start, fail, update, handleHistory, close:closeMap, isOpen, isReady:() => ready, spreadPins, placeTags};
})(typeof window !== 'undefined' ? window : globalThis);
