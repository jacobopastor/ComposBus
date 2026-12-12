import { TransportProvider } from './provider.js';

const LOCAL = './api/';
const LIVE_STOPS = 'https://streleira.org/stops';
const LEGACY = 'https://app.tussa.org/tussa/api';
const MONBUS = 'https://monbus.es/santiago';

function valueFrom(item, ...keys) {
  for (const key of keys) {
    const value = item?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function rowsFrom(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys) if (Array.isArray(payload?.[key])) return payload[key];
  if (Array.isArray(payload?.data)) return payload.data;
  if (payload?.data && typeof payload.data === 'object') return rowsFrom(payload.data, ...keys);
  if (payload?.result && typeof payload.result === 'object') return rowsFrom(payload.result, ...keys);
  return [];
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

async function requestJson(localPath, remoteRequests, options = {}) {
  const attempts = [
    ...(['localhost','127.0.0.1'].includes(location.hostname) ? [() => fetchJson(LOCAL + localPath, { signal: options.signal })] : []),
    ...remoteRequests.map(request => () => fetchJson(request.url, {
      method: request.method || 'GET',
      headers: request.body ? { 'Content-Type': 'application/json' } : undefined,
      body: request.body,
      signal: options.signal
    }))
  ];
  let lastError;
  for (const attempt of attempts) {
    try { return await attempt(); }
    catch (error) {
      if (options.signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError || new Error('No transport data source responded.');
}

function normaliseLine(line) {
  const id = String(valueFrom(line, 'sinoptico', 'code', 'codigo', 'id', 'nombre') ?? '').trim();
  const name = String(valueFrom(line, 'nombre', 'name', 'sinoptico', 'code', 'codigo', 'id') ?? '').trim();
  return id && name ? {
    id, name,
    providerId: String(valueFrom(line, 'id', 'route_id', 'line_id') ?? '').trim(),
    color: valueFrom(line, 'estilo', 'color', 'style') || ''
  } : null;
}

function normaliseStop(stop) {
  const id = String(valueFrom(stop, 'id', 'codigo', 'code', 'stop_id') ?? '').trim();
  const name = String(valueFrom(stop, 'nombre', 'name', 'stop_name') ?? '').trim();
  const coordinates = stop?.coordenadas || stop?.coordinates || stop?.location || stop || {};
  const lines = rowsFrom(stop, 'lineas', 'lines').map(normaliseLine).filter(Boolean);
  const latitude = Number(valueFrom(coordinates, 'latitud', 'latitude', 'lat'));
  const longitude = Number(valueFrom(coordinates, 'longitud', 'longitude', 'lon', 'lng'));
  if (!id || !name) return null;
  return {
    id, code: String(valueFrom(stop, 'codigo', 'code') ?? id), name,
    latitude: Number.isFinite(latitude) ? latitude : null,
    longitude: Number.isFinite(longitude) ? longitude : null,
    lines
  };
}

function toArrivalTime(item, fetchedAt) {
  if (Number.isFinite(item.minutosProximoPaso)) return fetchedAt + item.minutosProximoPaso * 60000;
  const absolute = valueFrom(item, 'arrivalAt', 'arrival_at', 'proximoPaso', 'horaLlegada', 'hora');
  if (absolute !== undefined) {
    const parsed = typeof absolute === 'number' ? absolute : Date.parse(String(absolute).replace(' ', 'T'));
    if (Number.isFinite(parsed)) return parsed;
  }
  const minutes = Number(valueFrom(item, 'minutos', 'minutes', 'minutosProximoPaso', 'minutesToArrival'));
  return Number.isFinite(minutes) ? fetchedAt + minutes * 60_000 : NaN;
}

function normaliseArrivals(payload) {
  const fetchedAt = Date.now();
  const rows = rowsFrom(payload, 'lineas', 'lines', 'arrivals', 'departures', 'llegadas');
  const arrivals = rows.map(item => {
    const arrivalAt = toArrivalTime(item, fetchedAt);
    const line = normaliseLine(item);
    return {
      arrivalAt,
      lineId: String(valueFrom(item, 'sinoptico', 'lineId', 'line_id', 'codigo') ?? line?.id ?? '').trim(),
      lineName: String(valueFrom(item, 'sinoptico', 'lineName', 'line_name', 'nombreLinea', 'nombre') ?? line?.name ?? '').trim(),
      routeName: item.nombre || '',
      destination: String(valueFrom(item, 'destino', 'destination', 'headsign', 'sentido') ?? '').trim(),
      source: 'realtime'
    };
  }).filter(item => Number.isFinite(item.arrivalAt));
  return { fetchedAt, arrivals };
}

function getId(route) {
  return String(valueFrom(route, 'id', 'codigo', 'code', 'route_id', 'tripId') ?? '').trim();
}

export class SantiagoProvider extends TransportProvider {
  constructor() {
    super({ id: 'santiago', name: 'Santiago bus network', status: 'best-effort' });
    this._stops = null;
    this._lines = null;
  }

  async getStops({ signal } = {}) {
    if (this._stops) return this._stops;
    const payload = await requestJson('stops', [
      { url: LIVE_STOPS, method: 'POST', body: JSON.stringify({ nombre: '' }) },
      { url: `${LEGACY}/paradas`, method: 'POST', body: JSON.stringify({ nombre: '' }) }
    ], { signal });
    const stops = rowsFrom(payload, 'paradas', 'stops').map(normaliseStop).filter(Boolean);
    if (!stops.length) throw new Error('The stop source returned no usable stops.');
    this._stops = stops;
    return stops;
  }

  async getArrivals(stopId, { signal } = {}) {
    const id = encodeURIComponent(String(stopId));
    const payload = await requestJson(`arrivals/${id}`, [
      { url: `${MONBUS}/rt/stops/${id}` },
      { url: `${LEGACY}/paradas/${id}` }
    ], { signal });
    return normaliseArrivals(payload);
  }

  async getLines({ signal } = {}) {
    if (this._lines) return this._lines;
    try {
      const payload = await requestJson('lines', [
        { url: `${MONBUS}/lines` },
        { url: `${LEGACY}/lineas` }
      ], { signal });
      const lines = rowsFrom(payload, 'lineas', 'lines').map(normaliseLine).filter(Boolean);
      if (lines.length) {
        this._lines = lines;
        return lines;
      }
    } catch { /* The stop catalogue still provides a useful line list. */ }
    const known = new Map();
    (this._stops || []).forEach(stop => stop.lines.forEach(line => known.set(line.id, line)));
    this._lines = [...known.values()];
    return this._lines;
  }

  // /trayectos/{id}/paradas is a directory, not the travel sequence.
  async getPaths(line) {
    const lines = await this.getLines();
    const id = lines.find(item => item.id === line)?.providerId;
    if (!id || !/^\d+$/.test(id)) throw Error('Missing line ID');
    const data = await requestJson('line/' + id, [{url: LEGACY + '/lineas/' + id}]);
    if (data.sinoptico !== line) throw Error('Unexpected line');
    return data.trayectos.map(route => {
      const stops = route.paradas.map(normaliseStop).filter(Boolean);
      if (stops.length < 2) throw Error('Incomplete route');
      return {stops, name: route.nombre || stops.at(-1).name};
    });
  }

  async getDirections(line, { signal } = {}) {
    const lines = await this.getLines({ signal });
    const match = lines.find(item => item.id === String(line) || item.name === String(line));
    const lineId = encodeURIComponent(match?.providerId || match?.id || String(line));
    const payload = await requestJson(`directions/${lineId}`, [
      { url: `${MONBUS}/lines/${lineId}/sentidos` },
      { url: `${LEGACY}/lineas/${lineId}/trayectos` }
    ], { signal });
    return rowsFrom(payload, 'sentidos', 'directions', 'trayectos', 'routes').map(item => ({
      id: getId(item),
      name: String(valueFrom(item, 'nombre', 'name', 'sentido', 'direction') ?? '').trim(),
      direction: String(valueFrom(item, 'sentido', 'direction') ?? '').trim()
    })).filter(item => item.id);
  }

  async getRoute(routeId, { signal } = {}) {
    const id = encodeURIComponent(String(routeId));
    const payload = await requestJson(`route-stops/${id}`, [
      { url: `${MONBUS}/rutas/${id}/stops` },
      { url: `${LEGACY}/trayectos/${id}/paradas` }
    ], { signal });
    const stops = rowsFrom(payload, 'paradas', 'stops', 'routeStops').map(normaliseStop).filter(Boolean);
    if (stops.filter(stop => Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)).length < 2) {
      throw new Error('The route source returned no usable ordered stop sequence.');
    }
    return stops;
  }

  async getVehiclePositions() {
    return { fetchedAt: Date.now(), positions: [], source: 'unavailable' };
  }
}
