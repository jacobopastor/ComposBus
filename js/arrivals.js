import {state, message} from './state.js';
import {mapWithLimit} from './pool.js';
import {APP_CONFIG} from './config.js';
import {describe, paths, stopList} from './routes.js';
const MAX_ARRIVAL_AGE_MS = 90_000;
const MAX_CLOCK_SKEW_MS = 5_000;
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
  const clock = new Intl.DateTimeFormat(locale, { timeZone:'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(timestamp);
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
      time: new Intl.DateTimeFormat(state.locale === 'en' ? 'en-GB' : state.locale + '-ES', { timeZone:'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(fetchedAt)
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
  if (!stop || document.hidden || state.activeTab !== 'stops') return;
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
    await describe(state.provider, stop, payload.arrivals, mapWithLimit, controller.signal);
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

export {fillOnward, loadArrivals, clearArrivalTimer};
