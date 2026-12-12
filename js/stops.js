const FAVORITES_KEY = 'composbus:favourites';
const LAST_STOP_KEY = 'composbus:last-stop';
let cachedFavouriteIds = [];
let useMemoryFavourites = false;
let cachedLastStop = null;
let useMemoryLastStop = false;

export function findStops(stops, query) {
  const normalise = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
  const normalised = normalise(query).trim();
  if (!normalised) return [];
  return stops.filter(stop => {
    const searchable = [stop.name, stop.id, stop.code, ...(stop.lines || []).flatMap(line => [line.id, line.name])];
    return searchable.some(value => normalise(value).includes(normalised));
  }).slice(0, 8);
}

export function getFavouriteIds() {
  if (useMemoryFavourites) return [...cachedFavouriteIds];
  try {
    const ids = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    cachedFavouriteIds = Array.isArray(ids) ? ids.map(String) : [];
    return [...cachedFavouriteIds];
  } catch {
    useMemoryFavourites = true;
    return [...cachedFavouriteIds];
  }
}

export function toggleFavourite(stopId) {
  const key = String(stopId);
  const ids = getFavouriteIds();
  const next = ids.includes(key) ? ids.filter(id => id !== key) : ids.concat(key);
  cachedFavouriteIds = next;
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(next)); }
  catch { useMemoryFavourites = true; }
  return next;
}

export function saveLastSelectedStop(stop) {
  if (!stop) return;
  cachedLastStop = { id: String(stop.id), name: stop.name };
  try { localStorage.setItem(LAST_STOP_KEY, JSON.stringify(cachedLastStop)); }
  catch { useMemoryLastStop = true; }
}

export function getLastSelectedStop() {
  if (useMemoryLastStop) return cachedLastStop;
  try {
    const value = JSON.parse(localStorage.getItem(LAST_STOP_KEY) || 'null');
    cachedLastStop = value && value.id ? value : null;
    return cachedLastStop;
  } catch {
    useMemoryLastStop = true;
    return cachedLastStop;
  }
}


export function forgetLastStop() {
  cachedLastStop = null;
  localStorage.removeItem(LAST_STOP_KEY);
}

export function clearStopPreferences() {
  cachedFavouriteIds = [];
  localStorage.removeItem(FAVORITES_KEY);
  forgetLastStop();
}
