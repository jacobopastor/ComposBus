import { planner, describe, paths, stopList } from './trip.js';
import { APP_CONFIG } from './config.js';
import { showPosition, createMap, centerMap, renderStopMarkers, renderEstimatedBusMarkers } from './map.js';
import { findStops, getFavouriteIds, toggleFavourite, saveLastSelectedStop, getLastSelectedStop } from './stops.js';
import { getActiveProvider } from './api/registry.js';
import { applyTranslations, loadLocale } from './i18n.js';

const languageKey = 'composbus:language';

const MAX_ARRIVAL_AGE_MS = 90_000;
const MAX_CLOCK_SKEW_MS = 5_000;
const state = {
  activeTab: 'stops', stops: [], translate: key => key, localeLoader: null,
  locale: 'es', provider: null, selectedStop: null,
  arrivalController: null, arrivalTimer: null, arrivalRequest: 0, catalogueFailed: false,
  betaInitialized: false, betaLines: [], betaDirections: [], betaController: null,
  betaRequest: 0, betaTimer: null
};

function readPreference(key) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function writePreference(key, value) {
  try { localStorage.setItem(key, value); }
  catch { /* The app remains usable when browser storage is disabled. */ }
}

function message(key, values = {}) {
  return Object.entries(values).reduce((text, [name, value]) => text.replaceAll('{' + name + '}', String(value)), state.translate(key));
}

function announce(text) {
  const node = document.getElementById('announcer');
  node.textContent = '';
  window.setTimeout(() => { node.textContent = text; }, 20);
}

function applyTheme(theme) {
  const saved = theme || 'system';
  const dark = saved === 'system'
    ? Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
    : saved === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#262d2b' : '#f5f1e8';
  const button = document.getElementById('theme-toggle');
  button.setAttribute('aria-label', state.translate('theme.toggle'));
  button.title = state.translate('theme.toggle');
  button.querySelector('span').textContent = saved === 'system' ? '◐' : dark ? '☾' : '☀';
}

function setActiveTab(tab) {
  state.activeTab = tab;
  const stops = tab === 'stops';
  document.getElementById('stops-panel').hidden = !stops;
  document.getElementById('buses-panel').hidden = tab !== 'buses';
  document.getElementById('trip-panel').hidden = tab !== 'trip';
  document.body.dataset.tab = tab;
  trip.view(tab);
  document.querySelectorAll('.tab-button').forEach(button => {
    const active = button.dataset.tab === tab;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const key = tab === 'trip' ? 'trip.nav' : stops ? 'map.statusStops' : 'map.statusBeta';
  const status = document.getElementById('map-status-text');
  status.dataset.i18n = key;
  status.textContent = state.translate(key);
}

function switchTab(tab) {
  setActiveTab(tab);
  if (tab === 'trip') {
    clearArrivalTimer();
    state.arrivalController?.abort();
    clearBetaTimer();
    state.betaController?.abort();
    renderEstimatedBusMarkers([]);
    renderStopMarkers(state.stops, selectStop);
  }
  if (tab === 'stops') {
    clearBetaTimer();
    state.betaController?.abort();
    state.betaRequest += 1;
    renderEstimatedBusMarkers([]);
    renderStopMarkers(state.stops, selectStop);
    if (state.selectedStop && state.provider) loadArrivals();
  }
  if (tab === 'buses') {
    clearArrivalTimer();
    state.arrivalController?.abort();
    renderStopMarkers([], selectStop);
    initializeBeta();
  }
}

function normaliseStops(payload) {
  if (!Array.isArray(payload)) throw new TypeError('The provider must return an array of normalized stops.');
  if (!payload.length) throw new TypeError('The provider returned an empty stop catalogue.');
  const ids = new Set();
  return payload.map(stop => {
    const id = String(stop?.id ?? '').trim();
    const name = String(stop?.name ?? '').trim();
    if (!id || !name || ids.has(id)) throw new TypeError('The stop catalogue contains a missing or duplicate stop identifier.');
    ids.add(id);
    const hasRawCoordinates = stop.latitude !== null && stop.latitude !== undefined && stop.latitude !== '' && stop.longitude !== null && stop.longitude !== undefined && stop.longitude !== '';
    const latitude = hasRawCoordinates ? Number(stop.latitude) : NaN;
    const longitude = hasRawCoordinates ? Number(stop.longitude) : NaN;
    const hasCoordinates = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
    const lines = Array.isArray(stop.lines) ? stop.lines.map(line => {
      if (typeof line === 'string' || typeof line === 'number') {
        const label = String(line).trim();
        return label ? { id: label, name: label } : null;
      }
      const lineId = String(line?.id ?? line?.name ?? '').trim();
      const lineName = String(line?.name ?? line?.id ?? '').trim();
      return lineId && lineName ? { id: lineId, name: lineName } : null;
    }).filter(Boolean) : [];
    return {
      id, name, code: String(stop.code ?? '').trim(),
      latitude: hasCoordinates ? latitude : null,
      longitude: hasCoordinates ? longitude : null,
      lines
    };
  });
}

function renderFavouriteStops() {
  const container = document.getElementById('favourite-stops');
  const ids = new Set(getFavouriteIds());
  const stops = state.stops.filter(stop => ids.has(String(stop.id)));
  container.replaceChildren();
  container.hidden = stops.length === 0;
  if (!stops.length) return;

  const heading = document.createElement('h3');
  heading.className = 'favourite-stops-heading';
  heading.textContent = state.translate('panel.favourites');
  container.append(heading);
  const list = document.createElement('div');
  list.className = 'favourite-stops-list';
  stops.forEach(stop => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'favourite-stop-link';
    button.textContent = stop.name;
    button.addEventListener('click', () => selectStop(stop));
    list.append(button);
  });
  container.append(list);
}

function setFavouriteButton() {
  const button = document.getElementById('favourite-toggle');
  if (!state.selectedStop) return;
  const active = getFavouriteIds().includes(String(state.selectedStop.id));
  button.setAttribute('aria-pressed', String(active));
  button.classList.toggle('is-favourite', active);
  button.querySelector('.favourite-star').textContent = active ? '★' : '☆';
  document.getElementById('favourite-label').textContent = state.translate(active ? 'panel.removeFavourite' : 'panel.addFavourite');
  button.title = state.translate(active ? 'panel.removeFavourite' : 'panel.addFavourite');
}

async function toggleLine(chip, line, stop) {
  const panel = document.getElementById('onward');
  const open = chip.getAttribute('aria-expanded') !== 'true';
  document.querySelectorAll('.stop-line-chip').forEach(node => node.setAttribute('aria-expanded', 'false'));
  panel.replaceChildren();
  if (!open) return;
  chip.setAttribute('aria-expanded', 'true');
  const body = document.createElement('div');
  panel.append(body);
  await fillOnward(body, line.id, stop);
}

async function fillOnward(body, lineId, stop) {
  body.textContent = state.translate('trip.loading');
  try {
    const routes = await paths(state.provider, lineId);
    body.replaceChildren();
    for (const route of routes) {
      const index = route.stops.findIndex(item => item.id === stop.id);
      if (index >= 0 && index < route.stops.length - 1) {
        body.append(stopList(route.stops.slice(index + 1), route.name));
      }
    }
    if (!body.childElementCount) body.textContent = state.translate('route.end');
  } catch { body.textContent = state.translate('trip.partial'); }
}

function renderSelectedStop(stop) {
  document.getElementById('onward').replaceChildren();
  document.getElementById('selected-stop-name').textContent = stop.name;
  document.getElementById('selected-stop-code').textContent = stop.code || stop.id;
  const lines = document.getElementById('selected-stop-lines');
  lines.replaceChildren();
  lines.setAttribute('aria-label', state.translate('panel.lines'));
  if (stop.lines.length) {
    stop.lines.forEach(line => {
      const chip = document.createElement('button');
      chip.setAttribute('aria-controls', 'onward');
      chip.setAttribute('aria-expanded', 'false');
      chip.onclick = () => toggleLine(chip, line, stop);
      chip.className = 'stop-line-chip';
      chip.textContent = line.name;
      chip.title = line.id;
      lines.append(chip);
    });
  } else {
    const empty = document.createElement('span');
    empty.className = 'stop-lines-empty';
    empty.textContent = state.translate('panel.linesUnavailable');
    lines.append(empty);
  }
  setFavouriteButton();
}

function showSearchResults(query) {
  const list = document.getElementById('search-results');
  const feedback = document.getElementById('search-feedback');
  const results = findStops(state.stops, query);
  document.getElementById('clear-search').hidden = !query;
  list.replaceChildren();
  if (!query) {
    list.hidden = true;
    feedback.textContent = '';
    return;
  }
  list.hidden = false;
  if (!results.length) {
    const text = state.stops.length ? state.translate('search.noMatches') : state.translate('search.pending');
    const item = document.createElement('div');
    item.className = 'search-result-empty';
    item.textContent = text;
    list.append(item);
    feedback.textContent = text;
    return;
  }
  results.forEach(stop => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-result';
    button.setAttribute('role', 'option');
    button.textContent = stop.name + ' · ' + (stop.code || stop.id);
    button.addEventListener('click', () => {
      selectStop(stop);
      list.hidden = true;
    });
    list.append(button);
  });
  feedback.textContent = results.length + ' ' + state.translate('search.matches');
}

function parseTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : NaN;
  }
  return NaN;
}

function setArrivalStatus(key, values = {}) {
  document.getElementById('arrival-status').textContent = message(key, values);
}

function formatArrivalTime(timestamp) {
  const locale = state.locale === 'gl' ? 'gl-ES' : state.locale === 'en' ? 'en-GB' : 'es-ES';
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(timestamp);
  const minutes = Math.ceil((timestamp - Date.now()) / 60_000);
  const relative = minutes < 1 ? state.translate('arrivals.lessThanMinute') : message('arrivals.inMinutes', { count: minutes });
  return { clock, relative };
}

function renderArrivals(payload) {
  const list = document.getElementById('arrival-list');
  const previous = new Map([...list.children].map(row => [row.dataset.key, row]));
  const next = [];
  if (!payload || !Array.isArray(payload.arrivals)) throw new TypeError('The provider returned an invalid arrival response.');

  const fetchedAt = parseTimestamp(payload.fetchedAt);
  const now = Date.now();
  if (!Number.isFinite(fetchedAt) || fetchedAt > now + MAX_CLOCK_SKEW_MS) throw new TypeError('The provider returned an invalid fetch timestamp.');
  if (now - fetchedAt > MAX_ARRIVAL_AGE_MS) {
    list.replaceChildren();
    setArrivalStatus('arrivals.stale');
    document.getElementById('panel-status').textContent = state.translate('panel.dataStale');
    return;
  }

  const arrivals = payload.arrivals.map(item => {
    const arrivalAt = parseTimestamp(item?.arrivalAt);
    if (!Number.isFinite(arrivalAt)) return null;
    return {
      arrivalAt,
      lineId: item.lineId || item.lineName,
      lineName: String(item.lineName ?? item.lineId ?? '').trim(),
      destination: String(item.destination ?? '').trim(),
      source: item.source === 'realtime' || item.source === 'scheduled' ? item.source : 'unknown'
    };
  }).filter(item => item && item.arrivalAt >= now - 60_000).sort((a, b) => a.arrivalAt - b.arrivalAt);

  if (!arrivals.length) {
    setArrivalStatus('arrivals.none');
  } else {
    const counts = new Map();
    const stop = state.selectedStop;
    arrivals.forEach(arrival => {
      const occurrence = counts.get(arrival.lineId) || 0;
      counts.set(arrival.lineId, occurrence + 1);
      const key = JSON.stringify([stop.id, arrival.lineId, occurrence, state.locale]);
      const row = previous.get(key) || document.createElement('li');
      row.dataset.key = key;
      row.className = 'arrival-row';
      let summary = row.querySelector('summary');
      if (!summary) {
        const details = document.createElement('details');
        summary = document.createElement('summary');
        const body = document.createElement('div');
        details.append(summary, body);
        details.ontoggle = () => {
          if (details.open && !body.childElementCount) fillOnward(body, arrival.lineId, stop);
        };
        row.append(details);
      }
      const line = document.createElement('span');
      line.className = 'arrival-line';
      line.textContent = arrival.lineName || state.translate('arrivals.lineUnknown');
      const destination = document.createElement('span');
      destination.className = 'arrival-destination';
      destination.textContent = arrival.destination || '—';
      const time = document.createElement('span');
      time.className = 'arrival-time';
      const formatted = formatArrivalTime(arrival.arrivalAt);
      time.textContent = formatted.clock;
      const relative = document.createElement('span');
      relative.className = 'arrival-relative';
      relative.textContent = formatted.relative;
      const source = document.createElement('span');
      source.className = 'arrival-source';
      source.textContent = state.translate('arrivals.source.' + arrival.source);
      summary.replaceChildren(line, destination, time, source, relative);
      next.push(row);
    });
    setArrivalStatus('arrivals.updated', {
      time: new Intl.DateTimeFormat(state.locale === 'en' ? 'en-GB' : state.locale + '-ES', { hour: '2-digit', minute: '2-digit' }).format(fetchedAt)
    });
  }
  for (const row of previous.values()) if (!next.includes(row)) row.remove();
  next.forEach((row, i) => {
    if (list.children[i] !== row) list.insertBefore(row, list.children[i] || null);
  });
  document.getElementById('panel-status').textContent = state.translate('panel.dataCurrent');
}

function clearArrivalTimer() {
  if (state.arrivalTimer !== null) window.clearTimeout(state.arrivalTimer);
  state.arrivalTimer = null;
}

function scheduleArrivalRefresh() {
  clearArrivalTimer();
  if (!state.provider || !state.selectedStop || document.hidden || state.activeTab !== 'stops') return;
  state.arrivalTimer = window.setTimeout(() => loadArrivals(), APP_CONFIG.data.updateIntervalMs);
}

async function loadArrivals() {
  const stop = state.selectedStop;
  const list = document.getElementById('arrival-list');
  if (!stop) return;
  clearArrivalTimer();
  state.arrivalController?.abort();
  const request = ++state.arrivalRequest;
  if (!state.provider) {
    list.replaceChildren();
    setArrivalStatus('arrivals.pending');
    document.getElementById('panel-status').textContent = state.translate('panel.updated');
    return;
  }

  const controller = new AbortController();
  state.arrivalController = controller;
  if (list.dataset.stop !== stop.id) list.replaceChildren();
  list.dataset.stop = stop.id;
  setArrivalStatus('arrivals.loading');
  try {
    const payload = await state.provider.getArrivals(stop.id, { signal: controller.signal });
    if (controller.signal.aborted || request !== state.arrivalRequest || state.selectedStop?.id !== stop.id) return;
    renderArrivals(payload);
    await describe(state.provider, stop, payload.arrivals, mapWithLimit);
    if (!controller.signal.aborted && request === state.arrivalRequest) renderArrivals(payload);
  } catch (error) {
    if (controller.signal.aborted || request !== state.arrivalRequest) return;
    list.replaceChildren();
    setArrivalStatus('arrivals.unavailable');
    document.getElementById('panel-status').textContent = state.translate('panel.dataUnavailable');
  } finally {
    if (state.arrivalController === controller) state.arrivalController = null;
    if (request === state.arrivalRequest) scheduleArrivalRefresh();
  }
}

function selectStop(stop) {
  if (state.activeTab === 'trip') return trip.choose(stop);
  state.selectedStop = stop;
  document.getElementById('stop-placeholder').hidden = true;
  document.getElementById('selected-stop').hidden = false;
  document.getElementById('stop-search').value = stop.name;
  document.getElementById('clear-search').hidden = false;
  document.getElementById('search-feedback').textContent = stop.name;
  renderSelectedStop(stop);
  saveLastSelectedStop(stop);
  if (Number.isFinite(stop.longitude) && Number.isFinite(stop.latitude)) centerMap(stop.longitude, stop.latitude, 16);
  announce(stop.name);
  loadArrivals();
}

function setEmptyPanelMode(mode) {
  const title = document.querySelector('.panel-message h2');
  const copy = document.querySelector('.panel-message .panel-copy');
  const feedCopy = document.querySelector('.feed-note p');
  if (mode === 'ready') {
    title.textContent = state.translate('panel.chooseStopTitle');
    copy.textContent = state.translate('panel.chooseStopCopy');
    feedCopy.textContent = state.translate('panel.feedConnected');
  } else if (mode === 'failed') {
    title.textContent = state.translate('panel.stopsUnavailable');
    copy.textContent = state.translate('panel.catalogueUnavailable');
    feedCopy.textContent = state.translate('panel.feedCopy');
  } else {
    title.textContent = state.translate('panel.pendingTitle');
    copy.textContent = state.translate('panel.pendingCopy');
    feedCopy.textContent = state.translate('panel.feedCopy');
  }
}

function setBetaStatus(key, values = {}) {
  document.getElementById('beta-status').textContent = message(key, values);
  document.querySelector('#buses-panel .panel-footer span:last-child').textContent = message(key, values);
}

function clearBetaTimer() {
  if (state.betaTimer !== null) window.clearTimeout(state.betaTimer);
  state.betaTimer = null;
}

function scheduleBetaRefresh() {
  clearBetaTimer();
  if (state.activeTab !== 'buses' || !document.getElementById('beta-direction').value) return;
  state.betaTimer = window.setTimeout(() => loadBetaPositions(), 60_000);
}

function stopLineMatch(arrival, line) {
  const expected = [line?.providerId, line?.id, line?.name].filter(Boolean).map(value => String(value).trim().toLocaleLowerCase());
  if (!expected.length) return true;
  const candidates = [arrival.lineId, arrival.lineName].map(value => String(value || '').trim().toLocaleLowerCase());
  return candidates.some(value => expected.some(id => value === id || value.startsWith(id + ' ') || value.startsWith(id + '·')));
}

function distanceMeters(first, second) {
  const radians = value => value * Math.PI / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const a = Math.sin(latitudeDelta / 2) ** 2 + Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function mapWithLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await mapper(items[index], index);
    }
  }));
  return results;
}

function estimatePositions(stops, stopArrivals, line) {
  const now = Date.now();
  const positions = [];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const first = stops[index];
    const second = stops[index + 1];
    if (![first.latitude, first.longitude, second.latitude, second.longitude].every(Number.isFinite)) continue;
    const firstArrival = (stopArrivals[index] || []).find(item => stopLineMatch(item, line)) || (stopArrivals[index] || [])[0];
    const secondArrival = (stopArrivals[index + 1] || []).find(item => stopLineMatch(item, line)) || (stopArrivals[index + 1] || [])[0];
    if (!firstArrival || !secondArrival) continue;
    const firstEta = (firstArrival.arrivalAt - now) / 60_000;
    const secondEta = (secondArrival.arrivalAt - now) / 60_000;
    const segmentMinutes = Math.max(0.6, Math.min(6, distanceMeters(first, second) / 300));

    // A bus may have passed the first stop while its next-stop prediction is still
    // visible. The time to the second stop then gives a rough position in this segment.
    if (secondEta < -0.5 || secondEta > segmentMinutes + 0.6 || firstEta <= secondEta + 0.75) continue;
    const fraction = Math.max(0.08, Math.min(0.92, 1 - Math.max(0, secondEta) / segmentMinutes));
    positions.push({
      id: `${line.id}-${index}`, lineName: line.id,
      destination: second.name,
      latitude: first.latitude + (second.latitude - first.latitude) * fraction,
      longitude: first.longitude + (second.longitude - first.longitude) * fraction,
      fromStop: first.name, toStop: second.name, etaMinutes: Math.max(0, secondEta)
    });
  }
  return positions;
}

function renderBetaPositions(positions) {
  const list = document.getElementById('beta-position-list');
  list.replaceChildren();
  renderEstimatedBusMarkers(positions);
  document.getElementById('beta-empty').hidden = positions.length > 0;
  positions.forEach(position => {
    const row = document.createElement('li');
    row.className = 'beta-position-row';
    const line = document.createElement('strong');
    line.textContent = position.lineName;
    const segment = document.createElement('span');
    segment.textContent = `${position.fromStop} → ${position.toStop}`;
    const detail = document.createElement('small');
    detail.textContent = message('beta.etaAtStop', { stop: position.toStop, minutes: Math.ceil(position.etaMinutes) });
    row.append(line, segment, detail);
    list.append(row);
  });
}

async function initializeBeta() {
  if (!state.provider) {
    setBetaStatus('beta.unavailable');
    document.getElementById('beta-empty').hidden = false;
    return;
  }
  if (state.betaInitialized) {
    if (document.getElementById('beta-direction').value) loadBetaPositions();
    return;
  }
  state.betaInitialized = true;
  setBetaStatus('beta.loading');
  try {
    const lines = await state.provider.getLines();
    if (state.activeTab !== 'buses') {
      state.betaInitialized = false;
      return;
    }
    if (!lines.length) throw new Error('No lines returned');
    state.betaLines = lines;
    const select = document.getElementById('beta-line');
    select.replaceChildren();
    lines.forEach(line => {
      const option = document.createElement('option');
      option.value = line.id;
      option.textContent = line.name === line.id ? line.name : `${line.id} · ${line.name}`;
      select.append(option);
    });
    const preferred = state.selectedStop?.lines?.find(stopLine => lines.some(line => line.id === stopLine.id));
    if (preferred) select.value = preferred.id;
    await loadBetaDirections();
  } catch {
    state.betaInitialized = false;
    setBetaStatus('beta.unavailable');
    document.getElementById('beta-empty').hidden = false;
  }
}

async function loadBetaDirections() {
  state.betaController?.abort();
  const controller = new AbortController();
  state.betaController = controller;
  const request = ++state.betaRequest;
  const lineSelect = document.getElementById('beta-line');
  const directionSelect = document.getElementById('beta-direction');
  const line = state.betaLines.find(item => item.id === lineSelect.value);
  directionSelect.replaceChildren();
  document.getElementById('full-route').hidden = true;
  directionSelect.disabled = true;
  document.getElementById('beta-position-list').replaceChildren();
  renderEstimatedBusMarkers([]);
  if (!line) return;
  setBetaStatus('beta.loading');
  try {
    const directions = (await paths(state.provider, line.id)).map((route,i) => ({...route, id:String(i)}));
    if (controller.signal.aborted || request !== state.betaRequest) return;
    state.betaDirections = directions;
    directions.forEach(direction => {
      const option = document.createElement('option');
      option.value = direction.id;
      option.textContent = direction.name || direction.direction || direction.id;
      directionSelect.append(option);
    });
    directionSelect.disabled = directions.length === 0;
    if (!directions.length) {
      document.getElementById('beta-empty').hidden = false;
      setBetaStatus('beta.noDirections');
      return;
    }
    document.getElementById('beta-empty').hidden = true;
    directionSelect.selectedIndex = 0;
    await loadBetaPositions();
  } catch {
    if (controller.signal.aborted || request !== state.betaRequest) return;
    document.getElementById('beta-empty').hidden = false;
    setBetaStatus('beta.noDirections');
  } finally {
    if (state.betaController === controller) state.betaController = null;
  }
}

async function loadBetaPositions() {
  clearBetaTimer();
  state.betaController?.abort();
  const controller = new AbortController();
  state.betaController = controller;
  const request = ++state.betaRequest;
  const line = state.betaLines.find(item => item.id === document.getElementById('beta-line').value);
  const routeId = document.getElementById('beta-direction').value;
  if (!line || !routeId || !state.provider) return;
  setBetaStatus('beta.loading');
  try {
    const direction = state.betaDirections.find(item => item.id === routeId);
    const routeStops = direction.stops;
    const full = document.getElementById('full-route');
    if (full.dataset.route !== line.id + '/' + routeId || full.hidden) {
      full.dataset.route = line.id + '/' + routeId;
      full.querySelector('div').replaceChildren(stopList(routeStops, direction.name));
      full.hidden = false;
      full.open = true;
    }
    if (controller.signal.aborted || request !== state.betaRequest || state.activeTab !== 'buses') return;
    const arrivalsByStop = await mapWithLimit(routeStops, APP_CONFIG.data.maxConcurrentRequests, async stop => {
      try {
        const result = await state.provider.getArrivals(stop.id, { signal: controller.signal });
        return result.arrivals;
      } catch { return []; }
    });
    if (controller.signal.aborted || request !== state.betaRequest || state.activeTab !== 'buses') return;
    const positions = estimatePositions(routeStops, arrivalsByStop, line);
    renderBetaPositions(positions);
    setBetaStatus(positions.length ? 'beta.positionsFound' : 'beta.noneFound', { count: positions.length });
    scheduleBetaRefresh();
  } catch {
    if (controller.signal.aborted || request !== state.betaRequest) return;
    renderBetaPositions([]);
    setBetaStatus('beta.routeUnavailable');
    scheduleBetaRefresh();
  } finally {
    if (state.betaController === controller) state.betaController = null;
  }
}

function connectControls() {
  document.querySelectorAll('.tab-button').forEach(button => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  const search = document.getElementById('stop-search');
  search.addEventListener('input', () => showSearchResults(search.value));
  document.getElementById('clear-search').addEventListener('click', () => {
    search.value = '';
    showSearchResults('');
    search.focus();
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.search-wrap')) document.getElementById('search-results').hidden = true;
  });
  document.getElementById('language-select').addEventListener('change', event => {
    state.localeLoader.setLocale(event.target.value);
    state.locale = event.target.value;
    state.translate = state.localeLoader.translate;
    writePreference(languageKey, event.target.value);
    applyTranslations(state.translate);
    setActiveTab(state.activeTab);
    applyTheme(document.documentElement.dataset.theme);
    setEmptyPanelMode(state.catalogueFailed ? 'failed' : state.provider ? 'ready' : 'pending');
    if (state.selectedStop) {
      renderSelectedStop(state.selectedStop);
      loadArrivals();
    }
    renderFavouriteStops();
  });
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    const next = document.documentElement.dataset.theme === system
      ? (system === 'dark' ? 'light' : 'dark') : 'system';

    applyTheme(next);
  });
  document.getElementById('favourite-toggle').addEventListener('click', () => {
    if (!state.selectedStop) return;
    toggleFavourite(state.selectedStop.id);
    setFavouriteButton();
    renderFavouriteStops();
  });
  document.getElementById('refresh-arrivals').addEventListener('click', () => loadArrivals());
  document.getElementById('beta-line').addEventListener('change', () => loadBetaDirections());
  document.getElementById('beta-direction').addEventListener('change', () => loadBetaPositions());
  document.getElementById('beta-refresh').addEventListener('click', () => loadBetaPositions());
  document.getElementById('locate-button').addEventListener('click', () => {
    if (!navigator.geolocation) return announce(state.translate('location.unsupported'));
    navigator.geolocation.getCurrentPosition(
      position => {
        showPosition(position.coords, state.translate('route.you'));
        announce(state.translate('location.centered'));
      },
      () => announce(state.translate('location.denied')),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearArrivalTimer();
      state.arrivalController?.abort();
    } else if (state.selectedStop && state.provider && state.activeTab === 'stops') {
      loadArrivals();
    }
  });
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {

    applyTheme('system');
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), {
      scope: new URL('../', import.meta.url).pathname
    });
  } catch { /* Offline installation is optional. */ }
}

const trip = planner(state, findStops, distanceMeters, mapWithLimit);

async function start() {
  const locale = await loadLocale(readPreference(languageKey) || navigator.language);
  state.localeLoader = locale;
  state.locale = locale.locale;
  state.translate = locale.translate;
  document.getElementById('language-select').value = locale.locale;
  applyTranslations(state.translate);
  applyTheme();
  connectControls();
  await createMap();

  state.provider = getActiveProvider();
  if (state.provider) {
    try {
      state.stops = normaliseStops(await state.provider.getStops());
      renderStopMarkers(state.stops, selectStop);
      renderFavouriteStops();
      setEmptyPanelMode('ready');
      document.getElementById('panel-status').textContent = state.translate('panel.updated');
      const saved = getLastSelectedStop();
      const lastStop = saved && state.stops.find(stop => String(stop.id) === String(saved.id));
      if (lastStop && state.activeTab === 'stops') selectStop(lastStop);
    } catch {
      state.stops = [];
      state.provider = null;
      state.catalogueFailed = true;
      setEmptyPanelMode('failed');
      document.getElementById('panel-status').textContent = state.translate('panel.catalogueUnavailable');
    }
  }

  setActiveTab(state.activeTab);
  registerServiceWorker();
}

start();
