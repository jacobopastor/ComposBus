import {networkData} from './network.js';
import {RequestCache} from './cache.js';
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
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort, {once:true});
  const timer = setTimeout(abort, 10000);
  try {
    const response = await fetch(url, {...options, signal:controller.signal, cache:'no-store'});
    if (!response.ok) throw Error('Transport HTTP ' + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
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

const madrid = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Madrid', dateStyle:'short', timeStyle:'medium'});
export function toArrivalTime(item, fetchedAt) {

  const absolute = valueFrom(item, 'arrivalAt', 'arrival_at', 'proximoPaso', 'horaLlegada', 'hora');
  if (absolute !== undefined) {
    // TUSSA timestamps are local to Santiago, even on a phone in a different zone.
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(absolute)) {
      const wall = Date.parse(absolute.replace(' ', 'T') + 'Z');
      for (const offset of [1, 2]) {
        const candidate = wall - offset * 3600000;
        if (Number.isFinite(candidate) && madrid.format(candidate).replace(' ', 'T') === new Date(wall).toISOString().slice(0,19)) return candidate;
      }
    }
    const parsed = typeof absolute === 'number' ? absolute : Date.parse(String(absolute).replace(' ', 'T'));
    if (Number.isFinite(parsed)) return parsed;
  }
  const minutes = Number(valueFrom(item, 'minutos', 'minutes', 'minutosProximoPaso', 'minutesToArrival'));
  return Number.isFinite(minutes) ? fetchedAt + minutes * 60_000 : NaN;
}

function normaliseArrivals(payload) {
  if (!Array.isArray(payload) && !['lineas','lines','arrivals','departures','llegadas','data','result']
    .some(key => payload?.[key] && typeof payload[key] === 'object')) throw Error('Unexpected arrival data');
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
      source: ['scheduled','realtime'].includes(item.source) ? item.source : 'unknown'
    };
  }).filter(item => Number.isFinite(item.arrivalAt));
  return { fetchedAt, arrivals };
}

export class SantiagoProvider extends TransportProvider {
  constructor() {
    super({ id: 'santiago', name: 'Santiago bus network', status: 'best-effort' });
    this._stops = null;
    this.cache = new RequestCache();
  }

  async getStops({ signal } = {}) {
    if (this._stops) return this._stops;
    this._stops = await networkData('stops',()=>this.fetchStops(signal),signal);
    return this._stops;
  }

  async fetchStops(signal) {
    const payload = await requestJson('stops', [
      { url: `${LEGACY}/paradas`, method: 'POST', body: JSON.stringify({ nombre: '' }) },
      { url: LIVE_STOPS, method: 'POST', body: JSON.stringify({ nombre: '' }) }
    ], { signal });
    const stops = rowsFrom(payload, 'paradas', 'stops').map(normaliseStop).filter(Boolean);
    if (!stops.length) throw new Error('The stop source returned no usable stops.');
    return stops;
  }

  async getArrivals(stopId, { signal } = {}) {
    const payload = await this.cache.read('stop:' + stopId, 12000,
      request => this.fetchArrivals(stopId, request), signal);
    return {fetchedAt:payload.fetchedAt, arrivals:payload.arrivals.map(item => ({...item}))};
  }

  async fetchArrivals(stopId, signal) {
    const id = encodeURIComponent(String(stopId));
    const payload = await requestJson(`arrivals/${id}`, [
      { url: `${LEGACY}/paradas/${id}` },
      { url: `${MONBUS}/rt/stops/${id}` }
    ], { signal });
    return normaliseArrivals(payload);
  }

  async getLines({ signal } = {}) {
    return this.cache.read('lines', 900000, request => networkData('lines',()=>this.fetchLines(request),request), signal);
  }

  async fetchLines(signal) {
    try {
      const payload = await requestJson('lines', [
        { url: `${LEGACY}/lineas` },
        { url: `${MONBUS}/lines` }
      ], { signal });
      const lines = rowsFrom(payload, 'lineas', 'lines').map(normaliseLine).filter(Boolean);
      if (lines.length) return lines;

    } catch (error) {
      if (signal.aborted) throw error;
    }
    const known = new Map();
    for (const stop of this._stops || []) {
      for (const line of stop.lines) if (line.providerId) known.set(line.id, line);
    }
    if (!known.size) throw Error('Missing lines');
    return [...known.values()];
  }

  // /trayectos/{id}/paradas is a directory, not the travel sequence.
  async getPaths(line, {signal} = {}) {
    return this.cache.read('route:' + line, 900000, request => networkData('route-'+line,()=>this.fetchPaths(line,request),request), signal);
  }

  async fetchPaths(line, signal) {
    const lines = await this.getLines({signal});
    const id = lines.find(item => item.id === line)?.providerId;
    if (!id || !/^\d+$/.test(id)) throw Error('Missing line ID');
    const data = await requestJson('line/' + id, [{url: LEGACY + '/lineas/' + id}], {signal});
    if (data.sinoptico !== line) throw Error('Unexpected line');
    if (!data.trayectos?.length) throw Error('Missing directions');
    return data.trayectos.map(route => {
      const stops = route.paradas.map(normaliseStop).filter(Boolean);
      if (stops.length < 2) throw Error('Incomplete route');
      return {stops, name: route.nombre || stops.at(-1).name};
    });
  }

}
