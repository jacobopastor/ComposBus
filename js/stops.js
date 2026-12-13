import {normalise} from './places.js';
const FAVORITES_KEY = 'composbus:favourites';
const LAST_STOP_KEY = 'composbus:last-stop';
let cachedFavouriteIds = [];
let useMemoryFavourites = false;
let cachedLastStop = null;
let useMemoryLastStop = false;

export function findStops(stops, query) {
  const key = normalise(query);
  if (!key) return [];
  const words = key.split(' ').filter(token=>!['de','del','do','da','das','dos'].includes(token));
  if (!words.length) return [];
  const rows = [];
  for (const stop of stops) {
    const name = normalise(stop.name);
    const code = String(stop.code || stop.id);
    let rank;
    if ([code,String(stop.id)].includes(key)) rank = 0;
    else if (name === key) rank = 1;
    else if (words.every(word=>name.includes(word))) rank = 2;
    else if (code.includes(key) || stop.lines?.some(line=>[line.id,line.name].some(v=>normalise(String(v || '')).includes(key)))) rank = 3;
    else continue;
    rows.push({stop,rank});
  }
  return rows.sort((a,b)=>a.rank-b.rank).slice(0,8).map(row=>row.stop);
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
