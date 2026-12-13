import { APP_CONFIG } from './config.js';

let mapInstance = null;
let markerLayer = null;
let catalogue = null;

let maplibreModule = null;

export async function createMap(onPoint) {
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
      attributionControl: {compact:true}, cooperativeGestures: false
    });
    mapInstance.addControl(new maplibreModule.NavigationControl({ showCompass: false }), 'bottom-right');
    markerLayer = new Map();
    mapInstance.on('moveend', separateNumbers);
    mapInstance.on('resize', separateNumbers);
    mapInstance.on('click', event => {
      if (!event.originalEvent.target.closest('button,a,.maplibregl-ctrl')) {
        onPoint({longitude:event.lngLat.lng, latitude:event.lngLat.lat});
      }
    });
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
    element.tabIndex = -1;
    element.title = stop.name + ' · ' + stop.code;
    element.addEventListener('click', event => { event.stopPropagation(); onSelect(stop); });
    const marker = new maplibreModule.Marker({ element, anchor: 'center' })
      .setLngLat([stop.longitude, stop.latitude]).addTo(mapInstance);
    markerLayer.set(String(stop.id), marker);
  });
}

let positionPin, boardingPin;
export function clearBoarding() {
  boardingPin?.remove();
  boardingPin = null;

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
  positionPin = pin(here, 'gps-origin', label);
  if (!boarding) return centerMap(...here, 16);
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

let targetPin, arrivalPin;
let numbered = [];

// Displace overlapping labels in screen pixels, leaving the anchor at the actual stop.
function separateNumbers() {
  if (!numbered.length) return;
  const canvas = mapInstance.getContainer();
  const taken = [targetPin,positionPin].filter(Boolean).map(pin=>mapInstance.project(pin.getLngLat()));
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const frame = canvas.getBoundingClientRect();
  const controls = [...canvas.parentElement.querySelectorAll('.maplibregl-ctrl, .locate-button, .map-status')]
    .map(node => node.getBoundingClientRect()).filter(box => box.width && box.height);
  for (const marker of numbered) {
    const p = mapInstance.project(marker.getLngLat());
    let dx = 0, dy = 0;
    if (p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) {
      for (let i=0; i<=140; i++) {
        const angle = i * 2.4;
        const radius = i ? 30 + Math.floor(i/10)*14 : 0;
        const x = p.x + Math.round(radius*Math.cos(angle));
        const y = p.y + Math.round(radius*Math.sin(angle));
        if (x<18 || y<18 || x>w-18 || y>h-24) continue;
        if (x>w-82 || y>h-80) continue;
        if (controls.some(box => x+frame.left>box.left-19 && x+frame.left<box.right+19 &&
          y+frame.top>box.top-19 && y+frame.top<box.bottom+19)) continue;
        if (taken.some(other=>Math.hypot(x-other.x,y-other.y)<36)) continue;
        dx = x-p.x;
        dy = y-p.y;
        taken.push({x,y});
        break;
      }
    }
    marker.setOffset([dx,dy]);
    const style = marker.getElement().style;
    style.setProperty('--dx', -dx+'px');
    style.setProperty('--dy', -dy+'px');
    style.setProperty('--reach', Math.hypot(dx,dy)+'px');
    style.setProperty('--angle', Math.atan2(-dy,-dx)+'rad');
    style.setProperty('--dot', dx || dy ? 'block' : 'none');
  }
}

export function showJourney(origin, target, nearby, originLabel, targetLabel, arrival = null) {
  positionPin?.remove();
  positionPin = null;
  targetPin?.remove();
  targetPin = null;
  arrivalPin?.remove();
  arrivalPin = null;
  clearBoarding();
  if (!mapInstance) return;
  mapInstance.stop();
  const wasFiltered = numbered.length > 0;
  for (const marker of numbered) marker.setOffset([0,0]);
  numbered = nearby.map(({stop})=>markerLayer.get(String(stop.id))).filter(Boolean);
  const ranks = new Map(nearby.map(({stop},i) => [String(stop.id), i+1]));
  if (wasFiltered || numbered.length) markerLayer.forEach((marker,id) => {
    const node = marker.getElement();
    const rank = ranks.get(id);
    node.hidden = ranks.size > 0 && !rank;
    node.classList.toggle('near-stop', !!rank);
    node.textContent = rank || '';
    node.tabIndex = rank ? 0 : -1;
    node.setAttribute('aria-label', (rank ? rank + ' · ' : '') + node.title);
  });
  if (origin) showPosition(origin, originLabel);
  if (!target) return;
  const element = document.createElement('span');
  element.className = 'journey-pin target-pin';
  element.title = targetLabel;
  element.setAttribute('role','img');
  element.setAttribute('aria-label',targetLabel);
  targetPin = new maplibreModule.Marker({element}).setLngLat([target.longitude,target.latitude]).addTo(mapInstance);
  const bounds = new maplibreModule.LngLatBounds().extend([target.longitude,target.latitude]);
  const points = nearby.length ? nearby.map(row => row.stop) : [origin].filter(Boolean);
  if (arrival) {
    const stop = document.createElement('span');
    stop.className = 'journey-pin arrival-pin';
    stop.setAttribute('role','img');
    stop.title = arrival.name;
    stop.setAttribute('aria-label', arrival.name);
    arrivalPin = new maplibreModule.Marker({element:stop}).setLngLat([arrival.longitude,arrival.latitude]).addTo(mapInstance);
    points.push(arrival);
  }
  for (const point of points) bounds.extend([point.longitude,point.latitude]);
  mapInstance.stop();
  mapInstance.resize();
  const box = mapInstance.getContainer();
  const inset = Math.min(68, Math.floor(box.clientHeight/3), Math.floor(box.clientWidth/4));
  const padding = {top:inset, left:inset, right:inset, bottom:box.clientWidth < 350 ? 88 : inset};
  mapInstance.fitBounds(bounds,{padding,maxZoom:17,animate:false});
  separateNumbers();
}
