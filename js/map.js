import { APP_CONFIG } from './config.js';

let mapInstance = null;
let markerLayer = null;
let catalogue = null;
let busMarkerLayer = null;
let maplibreModule = null;

export async function createMap() {
  const mapElement = document.getElementById('map');
  const unavailable = document.getElementById('map-unavailable');
  const status = document.getElementById('map-status-text');
  try {
    maplibreModule = await import('https://unpkg.com/maplibre-gl@6.21.0/dist/maplibre-gl.mjs');
    window.maplibregl = maplibreModule;
    mapInstance = new maplibreModule.Map({
      container: mapElement, style: APP_CONFIG.map.styleUrl,
      center: APP_CONFIG.city.center, zoom: APP_CONFIG.city.zoom,
      minZoom: APP_CONFIG.map.minZoom, maxZoom: APP_CONFIG.map.maxZoom,
      attributionControl: true, cooperativeGestures: true
    });
    mapInstance.addControl(new maplibreModule.NavigationControl({ showCompass: false }), 'bottom-right');
    markerLayer = new Map();
    busMarkerLayer = new Map();
    mapInstance.once('load', () => {
      document.querySelector('.map-status').dataset.state = 'ready';
      window.dispatchEvent(new CustomEvent('composbus:map-ready'));
    });
    mapInstance.on('error', event => {
      if (event && event.error && !mapInstance.loaded()) document.querySelector('.map-status').dataset.state = 'error';
    });
    return mapInstance;
  } catch {
    mapElement.hidden = true;
    unavailable.hidden = false;
    document.querySelector('.map-status').dataset.state = 'error';
    status.dataset.i18n = 'map.unavailable';
    window.dispatchEvent(new CustomEvent('composbus:map-unavailable'));
    return null;
  }
}

export function centerMap(longitude, latitude, zoom) {
  if (!mapInstance) return false;
  mapInstance.flyTo({ center: [longitude, latitude], zoom: zoom || APP_CONFIG.city.zoom, duration: 450 });
  return true;
}

export function renderStopMarkers(stops, onSelect) {
  if (!mapInstance || !markerLayer || !maplibreModule) return;
  if (!stops.length) return;
  if (catalogue === stops) return;
  catalogue = stops;
  markerLayer.forEach(marker => marker.remove());
  markerLayer.clear();
  stops.forEach(stop => {
    if (!Number.isFinite(stop.longitude) || !Number.isFinite(stop.latitude)) return;
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'stop-marker';
    element.setAttribute('aria-label', stop.name);
    element.title = stop.name;
    element.addEventListener('click', event => { event.stopPropagation(); onSelect(stop); });
    const marker = new maplibreModule.Marker({ element, anchor: 'center' })
      .setLngLat([stop.longitude, stop.latitude]).addTo(mapInstance);
    markerLayer.set(String(stop.id), marker);
  });
}

export function renderEstimatedBusMarkers(positions, onSelect = () => {}) {
  if (!mapInstance || !busMarkerLayer || !maplibreModule) return;
  busMarkerLayer.forEach(marker => marker.remove());
  busMarkerLayer.clear();
  positions.forEach((position, index) => {
    if (!Number.isFinite(position.longitude) || !Number.isFinite(position.latitude)) return;
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'estimated-bus-marker';
    element.textContent = position.lineName || 'BUS';
    element.setAttribute('aria-label', position.label || `Estimated ${position.lineName || 'bus'} position`);
    element.title = element.getAttribute('aria-label');
    element.addEventListener('click', event => { event.stopPropagation(); onSelect(position); });
    const marker = new maplibreModule.Marker({ element, anchor: 'center' })
      .setLngLat([position.longitude, position.latitude]).addTo(mapInstance);
    busMarkerLayer.set(`${position.id || position.lineName || 'bus'}-${index}`, marker);
  });
}


let positionPin, boardingPin;
export function clearBoarding() {
  boardingPin?.remove();
  boardingPin = null;
  if (positionPin?.getElement().classList.contains('manual-origin')) positionPin.remove();
}

export function showPosition(point, label, boarding = null) {
  if (!mapInstance) return;
  positionPin?.remove();
  clearBoarding();
  const here = [point.longitude, point.latitude];
  function pin(coords, style, text) {
    const element = document.createElement('span');
    element.className = 'journey-pin ' + style;
    element.title = text;
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', text);
    return new maplibreModule.Marker({element}).setLngLat(coords).addTo(mapInstance);
  }
  positionPin = pin(here, point.id ? 'manual-origin' : 'gps-origin', label);
  if (!boarding) return centerMap(...here, 15);
  const there = [boarding.longitude, boarding.latitude];
  boardingPin = pin(there, 'boarding-pin', boarding.name);
  mapInstance.stop();
  if (here.every((v,i) => v === there[i])) return centerMap(...here, 17);
  // Normalize both axes regardless of which side of the stop the user is on.
  const bounds = new maplibreModule.LngLatBounds().extend(here).extend(there);
  mapInstance.resize();
  const canvas = mapInstance.getContainer();
  const padding = Math.min(60, Math.floor(Math.min(canvas.clientWidth, canvas.clientHeight) / 4));
  mapInstance.fitBounds(bounds, {padding, maxZoom: 17, bearing: 0, pitch: 0, animate: false});
  mapInstance.triggerRepaint();
}
