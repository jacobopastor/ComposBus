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
    mapInstance.on('click', event => {
      if (!event.originalEvent.target.closest('button,a,.maplibregl-ctrl')) {
        onPoint({longitude:event.lngLat.lng, latitude:event.lngLat.lat});
      }
    });
    mapInstance.once('load', () => {
      paint();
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

let pins = [], geometry = null;
const xy = point=>[point.longitude,point.latitude];

function paint() {
  if (!mapInstance?.getStyle()?.layers?.length) return;
  const source = mapInstance.getSource('journey');
  const data = {type:'FeatureCollection',features:geometry || []};
  if (source) return source.setData(data);
  if (!mapInstance.isStyleLoaded()) return;
  mapInstance.addSource('journey',{type:'geojson',data});
  for (const kind of ['foot','bus']) {
    mapInstance.addLayer({id:'journey-'+kind,type:'line',source:'journey',
      filter:['==','kind',kind],layout:{'line-join':'round','line-cap':'round'},
      paint:kind==='foot' ? {'line-color':'#2364bc','line-width':3,'line-dasharray':[1,2]}
        : {'line-color':'#14755a','line-width':5}});
  }
  mapInstance.addLayer({id:'journey-stops',type:'circle',source:'journey',
    filter:['==','kind','stop'],paint:{'circle-radius':4,'circle-color':'#fff',
      'circle-stroke-width':2,'circle-stroke-color':'#14755a'}});
}

function addPin(point, style, text) {
  const element = document.createElement('span');
  element.className = 'journey-pin '+style;
  element.title = text;
  element.setAttribute('role','img');
  element.setAttribute('aria-label',text);
  pins.push(new maplibreModule.Marker({element}).setLngLat(xy(point)).addTo(mapInstance));
}

export function showJourney(origin, destination, row = null) {
  pins.forEach(pin=>pin.remove());
  pins = [];
  if (!mapInstance) return;
  mapInstance.stop();
  geometry = [];
  if (origin) addPin(origin,'gps-origin',origin.name);
  if (destination) addPin(destination,'target-pin',destination.name);
  const points = [origin,destination].filter(Boolean);
  if (row && origin && destination) {
    const bus = [row.stop,...row.middle,row.goal];
    const line = (kind,items)=>({type:'Feature',properties:{kind},geometry:{type:'LineString',coordinates:items.map(xy)}});
    geometry.push(line('foot',[origin,row.stop]),line('bus',bus),line('foot',[row.goal,destination]));
    for (const stop of row.middle) geometry.push({type:'Feature',properties:{kind:'stop'},geometry:{type:'Point',coordinates:xy(stop)}});
    if (row.transfer) addPin(row.transfer.stop,'transfer-pin',row.transfer.stop.name);
    addPin(row.stop,'boarding-pin',row.stop.name);
    addPin(row.goal,'arrival-pin',row.goal.name);
    points.push(...bus);
  }
  paint();
  if (!points.length) return;
  if (points.length===1) return centerMap(...xy(origin),16);
  const bounds = new maplibreModule.LngLatBounds();
  points.forEach(point=>bounds.extend(xy(point)));
  mapInstance.resize();
  const box = mapInstance.getContainer();
  const inset = Math.min(64,Math.floor(box.clientHeight/3),Math.floor(box.clientWidth/4));
  const padding = {top:inset,left:Math.min(84,box.clientWidth*0.28),right:Math.min(88,box.clientWidth*0.29),bottom:box.clientWidth<350 ? 88 : inset};
  mapInstance.fitBounds(bounds,{padding,maxZoom:17,animate:false});
}

export function showPosition(point,label) {
  showJourney({latitude:point.latitude,longitude:point.longitude,name:label},null);
}
