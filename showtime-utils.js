'use strict';
(() => {
  const languageLabels = {en:'English',id:'Indonesian',ko:'Korean',ja:'Japanese',zh:'Chinese',cmn:'Mandarin',
    yue:'Cantonese',th:'Thai',ms:'Malay',hi:'Hindi',ta:'Tamil',te:'Telugu',ml:'Malayalam',kn:'Kannada',
    fr:'French',es:'Spanish',de:'German',it:'Italian',ar:'Arabic',jv:'Javanese',su:'Sundanese',ban:'Balinese'};
  function languageName(code) { return languageLabels[code] || code; }
  function nextShowtime(date, times, now = Date.now()) {
    let next = null;
    for (const time of times) {
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
      // The date belongs to the saved schedule; every session is in Bali time.
      const start = Date.parse(`${date}T${time}:00+08:00`);
      if (start > now && (!next || start < next.start)) next = {time, start};
    }
    return next;
  }
  function matchesMovieType(format, type) {
    if (!type) return true;
    const category = /premiere/i.test(format) ? 'premiere' : /\bvip\b/i.test(format) ? 'vip' : /\bimax\b/i.test(format) ? 'imax' : '';
    if (type === 'regular') return /\b(?:regul[ae]r|deluxe)\b/i.test(format); // XXI writes "Reguler" (Indonesian) at some cinemas
    if (type === 'deluxe') return /\bdeluxe\b/i.test(format);
    if (type === 'executive') return /\bexecutive\b/i.test(format);
    // Big seats: the recliner and sofa rooms of every chain (XXI Premiere, Cinépolis VIP, Cineplex Executive).
    // IMAX is left out: it is a big screen with ordinary seats.
    if (type === 'big-seats') return category === 'premiere' || category === 'vip' || /\bexecutive\b/i.test(format);
    return type === 'premium' ? Boolean(category) : category === type;
  }
  function movieLanguageCodes(movie) {
    const info = movie?.languageInfo;
    return info?.status === 'verified' && Array.isArray(info.codes)
      ? info.codes.filter(code => typeof code === 'string' && /^[a-z]{2,3}$/.test(code)) : [];
  }
  function matchesMovieLanguage(movie, language) {
    const codes = movieLanguageCodes(movie);
    return !language || (language === 'unknown' ? !codes.length : codes.includes(language));
  }
  // What a language filter keeps: movies listed in that language, and movies whose language no source
  // reports yet, which may well be in it. The page marks those as not listed and never names a language for them.
  function languageFilterKeeps(movie, language) {
    return matchesMovieLanguage(movie, language) || (language !== 'unknown' && !movieLanguageCodes(movie).length);
  }
  // The films one cinema shows in a schedule: formats cheapest first, the lowest listed price,
  // and the next session. Films with a session still to come are first, soonest first.
  function cinemaFilms(schedule, cinemaId, now = Date.now()) {
    const films = new Map();
    const titles = new Map((schedule?.movies || []).map(movie => [movie.id, movie.title]));
    for (const screening of schedule?.screenings || []) {
      if (screening.cinemaId !== cinemaId || !titles.has(screening.movieId)) continue;
      const film = films.get(screening.movieId) || {movieId:screening.movieId, title:titles.get(screening.movieId), formats:new Map(), lowestPrice:null, next:null};
      const price = Number.isFinite(screening.price) ? screening.price : null;
      const known = film.formats.get(screening.format);
      film.formats.set(screening.format, known === undefined || known === null ? price : price === null ? known : Math.min(known, price));
      if (price !== null && (film.lowestPrice === null || price < film.lowestPrice)) film.lowestPrice = price;
      const next = nextShowtime(schedule.date, screening.times || [], now);
      if (next && (!film.next || next.start < film.next.start)) film.next = next;
      films.set(screening.movieId, film);
    }
    const cheapestFirst = ([nameA, a], [nameB, b]) => (a ?? Infinity) - (b ?? Infinity) || nameA.localeCompare(nameB);
    return [...films.values()]
      .map(film => ({...film, formats:[...film.formats].sort(cheapestFirst).map(([name]) => name)}))
      .sort((a, b) => (a.next?.start ?? Infinity) - (b.next?.start ?? Infinity) || a.title.localeCompare(b.title));
  }
  const byPrice = (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity);
  // One film's offers grouped by cinema, each cinema once with its formats. Cinemas follow the
  // venue sort: lowest price, soonest upcoming session, distance or name; formats inside a
  // cinema follow price, or the next session when sorting by time.
  function groupOffersByCinema(offers, sort, distanceOf) {
    const groups = new Map();
    for (const offer of offers) {
      if (!groups.has(offer.cinemaId)) groups.set(offer.cinemaId, {cinema:offer.cinema, offers:[]});
      groups.get(offer.cinemaId).offers.push(offer);
    }
    const formatOrder = sort === 'time'
      ? (a, b) => (a.next?.start ?? Infinity) - (b.next?.start ?? Infinity) || byPrice(a, b) || a.format.localeCompare(b.format)
      : (a, b) => byPrice(a, b) || a.format.localeCompare(b.format);
    return [...groups.values()].map(group => {
      const sorted = [...group.offers].sort(formatOrder);
      const prices = sorted.map(offer => offer.price).filter(Number.isFinite);
      const starts = sorted.map(offer => offer.next?.start).filter(Number.isFinite);
      return {cinema:group.cinema, offers:sorted, lowest:prices.length ? Math.min(...prices) : null, next:starts.length ? Math.min(...starts) : null};
    }).sort((a, b) => {
      const price = (a.lowest ?? Infinity) - (b.lowest ?? Infinity);
      const name = a.cinema.name.localeCompare(b.cinema.name);
      if (sort === 'time') return (a.next ?? Infinity) - (b.next ?? Infinity) || price || name;
      if (sort === 'distance' && distanceOf) return distanceOf(a.cinema) - distanceOf(b.cinema) || price || name;
      if (sort === 'name') return name || price;
      return price || name;
    });
  }
  // One line per film for the overview shown before a film is picked: most venues first.
  function summarizeMovies(movies, screenings, date, now = Date.now(), type = '') {
    return movies.map(movie => {
      const offers = screenings.filter(s => s.movieId === movie.id && matchesMovieType(s.format, type));
      const prices = offers.map(s => s.price).filter(Number.isFinite);
      return {movie, venues:new Set(offers.map(s => s.cinemaId)).size, lowest:prices.length ? Math.min(...prices) : null,
        next:nextShowtime(date, offers.flatMap(s => s.times), now)};
    }).filter(item => item.venues > 0)
      .sort((a, b) => b.venues - a.venues || a.movie.title.localeCompare(b.movie.title));
  }
  // Calendar days as YYYY-MM-DD strings (Bali dates); UTC arithmetic has no daylight-saving gaps.
  function addDays(date, days) {
    const day = new Date(`${date}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + days);
    return day.toISOString().slice(0, 10);
  }
  function dayLabel(date, today) {
    if (date === today) return 'Today';
    if (date === addDays(today, 1)) return 'Tomorrow';
    if (date === addDays(today, -1)) return 'Yesterday';
    return new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
  }
  // The next day's early listings, as announced by the saved snapshot: offered only when they are
  // for the day after it, list at least one film, and fall on today or tomorrow in Bali.
  function nextDayInfo(schedule, today) {
    const next = schedule?.next;
    if (!next || typeof next.date !== 'string' || !Array.isArray(next.movieIds)) return null;
    const movieIds = next.movieIds.filter(id => typeof id === 'string');
    if (!movieIds.length || next.date !== addDays(schedule.date, 1) || next.date < today || next.date > addDays(today, 1)) return null;
    return {date:next.date, movieIds, label:dayLabel(next.date, today)};
  }
  const shortDate = date => new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
  // The one notice Compare shows about the saved day (the map popup uses the same words):
  // a schedule from before today always says so, today's says so once every session has started.
  // The schedule refreshes around 07:17 and 13:17 WITA, so after midnight the saved day is yesterday.
  function scheduleNotice(date, today, {allStarted = false, subject = ''} = {}) {
    if (date === today) return allStarted ? `All of today’s sessions${subject} have started. Tomorrow’s listings usually arrive around 07:17 WITA.` : '';
    if (date === addDays(today, -1)) return `These are yesterday’s listings (${shortDate(date)}). Today’s usually arrive around 07:17 WITA.`;
    return `These are saved listings for ${shortDate(date)}, not today’s.`;
  }
  // A short name for a saved schedule: "Today’s listings", "Yesterday’s listings" or "Listings for 15 Dec".
  function listingsName(date, today) {
    const label = dayLabel(date, today);
    return /^(?:Today|Yesterday|Tomorrow)$/.test(label) ? `${label}’s listings` : `Listings for ${label}`;
  }
  // A downloaded showtimes-next.json is used only if it is the day the snapshot announced.
  function isNextListing(data, offer) {
    return Boolean(data && offer && data.date === offer.date && Array.isArray(data.movies)
      && Array.isArray(data.screenings) && data.screenings.length > 0);
  }
  const helpers = {nextShowtime, matchesMovieType, movieLanguageCodes, matchesMovieLanguage, languageFilterKeeps, languageName, cinemaFilms, groupOffersByCinema, summarizeMovies,
    addDays, dayLabel, nextDayInfo, isNextListing, scheduleNotice, listingsName};
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  else window.CinemaShowtimes = helpers;
})();
