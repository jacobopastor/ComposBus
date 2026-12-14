import {distanceMeters} from './location.js';

export function normalise(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\d]+/gu,' ').trim()
    .replace(/\b(plaza|pza|plz)\b/g,'praza').replace(/\b(calle|rua)\b/g,'rua')
    .replace(/\b(avda|av)\b/g,'avenida').replace(/\b(estacion|estacao)\b/g,'estacion')
    .replace(/\b(aeropuerto|airport)\b/g,'aeroporto').replace(/\bsan cayetano\b/g,'san caetano');
}

function streetKey(value) {
  return normalise(value).replace(/^(rua|calle|r|c|avda|av|avenida|praza|plaza|pza|lugar|travesia|camino|estrada|paseo) /,'')
    .split(' ').filter(token => !['de','del','do','da','das','dos','la','el','a','o','n','no','numero'].includes(token)).join(' ');
}

export function streetIndex(data) {
  return Object.entries(data).map(([name,numbers]) => ({name,numbers,key:streetKey(name)}));
}

function oneEdit(a,b) {
  if (Math.abs(a.length-b.length)>1) return false;
  let i=0;
  while (i<a.length && a[i]===b[i]) i++;
  if (a.length>b.length) return a.slice(i+1)===b.slice(i);
  if (a.length<b.length) return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1) ||
    (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
}

export function addresses(index, query) {
  const match = normalise(query).replace(/(\p{L})(\d+)/gu,'$1 $2').match(/^(.+?) (\d+[a-z]?)$/);
  const key = streetKey(match ? match[1] : query);
  if (key.length < 2) return [];
  const number = match?.[2].toUpperCase();
  if (!match && /^\d+$/.test(key)) return [];
  const words = key.split(' ');
  const kind = normalise(query).split(' ')[0];
  const score = row => (row.key === key ? 0 : row.key.startsWith(key) ? 2 : 4)
    + Number(!normalise(row.name).startsWith(kind + ' '));
  const eligible = index.filter(row=>!number || Object.hasOwn(row.numbers,number));
  let matches = eligible.filter(row=>words.every(word=>row.key.includes(word)));
  // Suggest a spelling correction only when there is no literal match.
  if (!matches.length && key.length >= 5) matches = eligible.filter(row=>oneEdit(key,row.key));
  matches.sort((a,b) => score(a)-score(b) || a.key.length-b.key.length);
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

// Approximate landmarks anchored to local streets or transport stops.
const landmarks = [
  ['Catedral de Santiago de Compostela','catedral cathedral santiago compostela obradoiro','Praza Obradoiro'],
  ['Concello de Santiago · Pazo de Raxoi','ayuntamiento concello pazo raxoi','Praza Obradoiro'],
  ['Universidade de Santiago · Reitoría','usc universidad universidade reitoria rectorado','Praza Universidade'],
  ['Hospital Clínico Universitario','chus hospital clinico universitario santiago',278],
  ['Hospital Provincial','hospital provincial conxo',280],
  ['Hospital Gil Casares','hospital gil casares',681],
  ['Estación Intermodal · Tren','estacion intermodal tren renfe ferrocarril railway train',691],
  ['Estación Intermodal · Autobuses','estacion intermodal bus autobuses autocares',591],
  ['Aeroporto Rosalía de Castro','aeroporto lavacolla rosalia castro scq santiago',321],
  ['Cidade da Cultura','cidade ciudad cultura gaias biblioteca galicia',683],
  ['Parque da Alameda','parque alameda',553],
  ['Mercado de Abastos','praza mercado abastos',660],
  ['Auditorio de Galicia','auditorio galicia burgo nacions',135],
  ['Palacio de Congresos','palacio congresos san lazaro',560],
  ['Multiusos Fontes do Sar','multiusos fontes sar obradoiro baloncesto',324],
  ['Monte do Gozo','monte gozo',320],
  ['Xunta de Galicia · San Caetano','xunta galicia san caetano',50]
];

export function localPlaces(index,stops,query) {
  const key = normalise(query).split(' ').filter(token=>!['de','del','do','da','das','dos','la','el','a','o'].includes(token)).join(' ');
  if (key.length < 3 || /\d/.test(key)) return [];
  const results = [];
  for (const [name,terms,anchor] of landmarks) {
    if (!key.split(' ').every(word=>terms.split(' ').some(term=>term.startsWith(word)))) continue;
    const point = typeof anchor === 'number' ? stops.find(stop=>String(stop.id)===String(anchor))
      : addresses(index,anchor).find(place=>place.name===anchor);
    if (Number.isFinite(point?.latitude) && Number.isFinite(point.longitude)) {
      results.push({name,latitude:point.latitude,longitude:point.longitude});
    }
  }
  return results.slice(0,3);
}

// Group platforms by geographic name. A suggestion carries no stop ID or direction.
export function locations(index,stops,query) {
  const q = normalise(query);
  if (!q || /^\d+$/.test(q)) return [];
  const streets = addresses(index,query);
  const places = localPlaces(index,stops,query);
  if (q==='aeroporto' && places.length) return [...places,...streets];
  const key = streetKey(q);
  const groups = new Map();
  if (key.length>=3 && !/\d/.test(q)) {
    for (const stop of stops) {
      if (![stop.latitude,stop.longitude].every(Number.isFinite)) continue;
      const name = stop.name.replace(/\s*\(.*?\)/g,'').replace(/\s+(?:n[º°.]?\s*)?\d+[ab]?$/i,'').trim();
      const id = streetKey(name);
      if (!id.includes(key)) continue;
      if (!groups.has(id)) groups.set(id,{name,longitude:0,latitude:0,count:0});
      const group = groups.get(id);
      group.longitude += stop.longitude;
      group.latitude += stop.latitude;
      group.count++;
    }
  }
  const references = [...groups.values()].map(({name,latitude,longitude,count})=>({
    name,latitude:latitude/count,longitude:longitude/count
  }));
  const unique = new Map();
  for (const point of [...streets,...places,...references]) {
    const id = streetKey(point.name);
    if (!unique.has(id)) unique.set(id,point);
  }
  return [...unique.values()].sort((a,b)=>Number(streetKey(b.name)===key)-Number(streetKey(a.name)===key)).slice(0,6);
}
