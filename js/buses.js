import {state, message} from './state.js';
import {mapWithLimit} from './pool.js';
import {APP_CONFIG} from './config.js';
import {distanceMeters} from './location.js';
import {paths, stopList} from './routes.js';
import {renderEstimatedBusMarkers} from './map.js';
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
  if (document.hidden || state.activeTab !== 'buses' || !document.getElementById('beta-direction').value) return;
  state.betaTimer = window.setTimeout(() => loadBetaPositions(), 60_000);
}

function stopLineMatch(arrival, line) {
  const expected = [line?.providerId, line?.id, line?.name].filter(Boolean).map(value => String(value).trim().toLocaleLowerCase());
  if (!expected.length) return false;
  const candidates = [arrival.lineId, arrival.lineName].map(value => String(value || '').trim().toLocaleLowerCase());
  return candidates.some(value => expected.some(id => value === id || value.startsWith(id + ' ') || value.startsWith(id + '·')));
}

function estimatePositions(stops, stopArrivals, line) {
  const now = Date.now();
  const positions = [];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const first = stops[index];
    const second = stops[index + 1];
    if (![first.latitude, first.longitude, second.latitude, second.longitude].every(Number.isFinite)) continue;
    const firstArrival = (stopArrivals[index] || []).find(item => stopLineMatch(item, line));
    const secondArrival = (stopArrivals[index + 1] || []).find(item => stopLineMatch(item, line));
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
    else if (state.betaLines.length) loadBetaDirections();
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
    const directions = (await paths(state.provider, line.id, controller.signal)).map((route,i) => ({...route, id:String(i)}));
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
  if (document.hidden || state.activeTab !== 'buses') return;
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
    const routes = await paths(state.provider, line.id, controller.signal);
    if (controller.signal.aborted || request !== state.betaRequest) return;
    const selected = state.betaDirections.find(d => d.id === routeId);
    const direction = routes[Number(routeId)]?.name === selected?.name
      ? routes[Number(routeId)] : routes.find(item => item.name === selected?.name);
    if (!direction) throw Error('Direction changed');
    const routeStops = direction.stops;
    const full = document.getElementById('full-route');
    if (full.dataset.route !== line.id + '/' + routeId || full.hidden || full.stops !== routeStops) {
      full.stops = routeStops;
      full.dataset.route = line.id + '/' + routeId;
      full.querySelector('div').replaceChildren(stopList(routeStops, direction.name));
      full.hidden = false;
      full.open = true;
    }
    if (controller.signal.aborted || request !== state.betaRequest || state.activeTab !== 'buses') return;
    const arrivalsByStop = await mapWithLimit(routeStops, APP_CONFIG.data.maxConcurrentRequests, async stop => {
      if (controller.signal.aborted) return [];
      try {
        const result = await state.provider.getArrivals(stop.id, { signal: controller.signal });
        return result.arrivals;
      } catch { return []; }
    });
    if (controller.signal.aborted || request !== state.betaRequest || state.activeTab !== 'buses') return;
    const positions = estimatePositions(routeStops, arrivalsByStop, line);
    renderBetaPositions(positions);
    const label = positions.length === 1 ? 'beta.single' : 'beta.positionsFound';
    setBetaStatus(positions.length ? label : 'beta.noneFound', { count: positions.length });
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

export {initializeBeta, loadBetaDirections, loadBetaPositions, clearBetaTimer, estimatePositions};
