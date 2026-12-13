import {distanceMeters} from './location.js';

function normalise(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\d]+/gu,' ').trim();
}

function streetKey(value) {
  return normalise(value).replace(/^(rua|calle|r|c|avda|av|avenida|praza|plaza|pza|lugar|travesia|camino|estrada|paseo) /,'')
    .split(' ').filter(token => !['de','del','do','da','das','dos','la','el','a','o','n','no','numero'].includes(token)).join(' ');
}

export function streetIndex(data) {
  return Object.entries(data).map(([name,numbers]) => ({name,numbers,key:streetKey(name)}));
}

export function addresses(index, query) {
  const match = normalise(query).match(/^(.+?) (\d+[a-z]?)$/);
  const key = streetKey(match ? match[1] : query);
  if (key.length < 2) return [];
  const number = match?.[2].toUpperCase();
  const matches = index.filter(row => row.key.includes(key) && (!number || Object.hasOwn(row.numbers,number)))
    .sort((a,b) => Number(b.key.startsWith(key))-Number(a.key.startsWith(key)) || a.key.length-b.key.length);
  return matches.slice(0,4).map(({name,numbers}) => {
    const entries = Object.values(numbers);
    const [longitude,latitude] = number ? numbers[number] : entries[Math.floor(entries.length/2)];
    return {name:number ? name + ', ' + number : name, longitude, latitude};
  });
}

export function closestStops(stops,point) {
  return stops.filter(stop=>Number.isFinite(stop.latitude) && Number.isFinite(stop.longitude)).map(stop=>({stop, meters:distanceMeters(point,stop)}))
    .filter(row=>Number.isFinite(row.meters)).sort((a,b)=>a.meters-b.meters).slice(0,5);
}

export async function searchMap(query,signal) {
  const url = new URL('https://photon.komoot.io/api/');
  url.search = new URLSearchParams({q:query,limit:5,bbox:'-8.75,42.71,-8.32,43.04',lat:42.8782,lon:-8.5449});
  const response = await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok) throw new Error('Map search unavailable');
  const data = await response.json();
  return data.features.map(({geometry,properties:p})=>{
    const [longitude,latitude] = geometry.coordinates;
    const name = [...new Set([p.name,[p.street,p.housenumber].filter(Boolean).join(' '),p.locality || p.city].filter(Boolean))].join(' · ');
    return {name,longitude,latitude};
  }).filter(p=>p.name && Number.isFinite(p.longitude) && Number.isFinite(p.latitude));
}
