import {locations} from '../js/places.js';
import {directLines,connections,transfers,rank,duration,applyTimes} from '../js/planning.js';
import {networkData} from '../js/api/network.js';
import {addresses, streetIndex, closestStops, localPlaces} from '../js/places.js';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {estimatePositions} from '../js/buses.js';
import {distanceMeters} from '../js/location.js';
import {RequestCache} from '../js/api/cache.js';
import {SantiagoProvider, toArrivalTime} from '../js/api/santiago.js';
import {recommendArrival, candidatesForLine} from '../js/routes.js';
import {mapWithLimit} from '../js/pool.js';
import {findStops} from '../js/stops.js';

const line = {id:'L5'};
const stops = [...'ABCD'].map((id,i) => ({id, name:'Rúa '+id, latitude:42.88+i*.002, longitude:-8.54}));
const [a,b,c,d] = stops;
const arrival = (lineId, minutes) => ({lineId, arrivalAt:Date.now()+minutes*60000});
const plan = (...variants) => candidatesForLine(variants.map(stops => ({name:'L5', stops})), line, d, a, distanceMeters);

test('A prediction for another line cannot create an estimated bus', () => {
  const second = [arrival('L5', .4)];
  assert.equal(estimatePositions([a,b],[[arrival('L50',6)],second],line).length,0);
  assert.equal(estimatePositions([a,b],[[arrival('L5',6)],second],line).length,1);
});
test('Circular journey ends at the next destination and retains distinct variants', () => {
  const rows = plan([a,b,d,c,d],[a,c,d]).filter(r=>r.stop===a);
  assert.deepEqual(rows.map(r=>r.middle),[[b],[c]]);
  assert.notEqual(rows[0].key,rows[1].key);
});
test('Ambiguous direction is flagged and stops beyond one kilometre excluded', () => {
  const far = {...a,latitude:42.91};
  assert.equal(plan([far,d]).length,0);
  assert.equal(plan([a,d],[d,a,c])[0].valid,false);
  assert.ok(distanceMeters(a,b)>220 && distanceMeters(a,b)<224);
});
test('Stop search ignores accents',()=>assert.deepEqual(findStops(stops,'rua b'),[b]));
test('Absolute Santiago time takes priority in winter and summer',()=>{
  for (const [month,hour] of [['12','11'],['07','10']]) {
    const date = '2026-'+month+'-12';
    assert.equal(toArrivalTime({proximoPaso:date+' 12:15',minutosProximoPaso:3},0),Date.parse(date+'T'+hour+':15Z'));
  }
  assert.equal(toArrivalTime({minutes:3},0),180000);
  assert.ok(Number.isNaN(toArrivalTime({},0)));
});
test('Shared requests isolate cancellation and reuse successful values', async()=>{
  const cache = new RequestCache();
  const controller = new AbortController();
  let calls = 0;
  const load = signal => { calls++; signal.throwIfAborted(); return 42; };
  const first = cache.read('L5',500,load,controller.signal);
  const second = cache.read('L5',500,load);
  controller.abort();
  await assert.rejects(first,{name:'AbortError'});
  assert.equal(await second,42);
  assert.equal(await cache.read('L5',500,load),42);
  assert.equal(calls,1);
});
test('Expired and failed requests are retried',async()=>{
  const cache = new RequestCache();
  await assert.rejects(cache.read('a',100,()=>{throw Error('offline')}));
  assert.equal(await cache.read('a',0,()=>1),1);
  assert.equal(await cache.read('a',100,()=>2),2);
});
test('A view cannot modify cached arrival data seen by another view', async()=>{
  const provider = new SantiagoProvider();
  provider.fetchArrivals = async()=>({fetchedAt:1,arrivals:[arrival('L5',3)]});
  (await provider.getArrivals(48)).arrivals[0].destination='test';
  assert.equal((await provider.getArrivals(48)).arrivals[0].destination,undefined);
});

const streets = streetIndex(JSON.parse(readFileSync(new URL('../assets/santiago.json',import.meta.url))));
test('Santiago address search tolerates language, punctuation and accents', () => {
  const [point] = addresses(streets,'Rúa do Franco, 12');
  assert.equal(point.name,'Rúa Franco, 12');
  assert.ok(distanceMeters(point,{latitude:42.87859,longitude:-8.54522})<3);
  assert.deepEqual(addresses(streets,'Calle del Franco 12')[0],point);
  assert.equal(addresses(streets,'Avenida de Rosalía de Castro')[0].name,'Avenida Rosalia De Castro');
  assert.equal(addresses(streets,'048').length,0);
  assert.equal(addresses(streets,'Franco 99999').length,0);
});

test('Nearby choices skip missing coordinates, sort by distance and cap at five',()=>{
  const points = [1,6,2,4,3,5].map(i=>({id:i,latitude:42.88,longitude:-8.54+i*.001}));
  const near = closestStops([{latitude:null,longitude:null},...points],a);
  assert.deepEqual(near.map(row=>row.stop.id),[1,2,3,4,5]);
  assert.ok(near[0].meters>75 && near[0].meters<90);
});

test('Local landmarks, reordered streets, abbreviations and stop codes',()=>{
  assert.equal(localPlaces(streets,[],'catedral santiago')[0].name,'Catedral de Santiago de Compostela');
  assert.equal(addresses(streets,'Caetano San')[0].name,'Rúa San Caetano');
  assert.equal(addresses(streets,'Praza de Galica')[0].name,'Praza Galicia');
  assert.equal(addresses(streets,'Rúa de San Caetno')[0].name,'Rúa San Caetano');
  assert.deepEqual(localPlaces(streets,[{...a,id:'135'}],'Praza de Galicia'),[]);
  assert.equal(addresses(streets,'Plaza de Galicia')[0].name,'Praza Galicia');
  assert.equal(addresses(streets,'Franco12')[0].name,'Rúa Franco, 12');
  assert.equal(findStops([{name:'Praza de Galicia',id:'409'}],'plaza galicia')[0].id,'409');
});

test('Compare boarding walks in the correct direction even if the other stop is closer to the destination',async()=>{
  const options = [c,d].map((point,i)=>({meters:10+i*20,stop:{...point,lines:[line]}}));
  const provider={getPaths:async()=>[{name:'out',stops:[a,d]},{name:'back',stops:[b,c]}]};
  const pick = (origin,nearby=options)=>recommendArrival(nearby,origin,provider,distanceMeters,mapWithLimit,new AbortController().signal);
  assert.equal((await pick(a)).stop.id,d.id);
  assert.equal((await pick(b)).stop.id,c.id);
  assert.equal(await pick(a,[options[0],{...options[1],meters:150}]),null);
  provider.getPaths=async()=>[{name:'wrong way',stops:[d,c,a]}];
  assert.equal(await pick(a),null);
  provider.getPaths=async()=>{throw Error('offline')};
  assert.equal(await pick(a),null);
});

test('Both tabs and the trip planner have translations in all supported languages',()=>{
  const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.deepEqual([...html.matchAll(/role="tab"[^>]+data-tab="(.*?)"/g)].map(m=>m[1]),['trip','stops']);
  const keys = [...html.matchAll(/data-i18n(?:-placeholder|-title)?="(.*?)"/g)].map(m=>m[1]);
  for (const locale of ['es','gl','en']) {
    const data = JSON.parse(readFileSync(new URL('../locales/'+locale+'.json',import.meta.url)));
    for (const key of keys) assert.ok(data[key],locale+': '+key);
  }
});

test('Planner collapses platforms and strips stop identifiers',()=>{
  const results=locations(streets,[{...a,name:'Praza de Galicia'},{...b,name:'Praza de Galicia nº 3'}],'Praza de Galicia');
  assert.equal(results.length,1);
  assert.equal(results[0].id,undefined);
  assert.deepEqual(locations(streets,stops,'048'),[]);
  assert.equal(locations(streets,[{...a,id:'321'}],'Aeropuerto')[0].name,'Aeroporto Rosalía de Castro');
});

test('Direct planning considers both walks, filters direction and ignores missed arrivals',()=>{
  const network=stops.map(s=>({...s,lines:[line]}));
  const [group]=directLines(network,a,d);
  const rows=connections([{stops,name:'Outbound'}],group,a);
  assert.ok(rows.every(r=>r.last<=500 && r.meters<=1000 && r.goal.id>r.stop.id));
  const now=Date.now();
  applyTimes(rows,'A',[{arrivalAt:now-60000,lineId:'L5'},{arrivalAt:now+600000,lineId:'L5'}],now);
  const [best]=rank(rows,now);
  assert.equal(best.stop.id,'A');
  assert.equal(best.time,now+600000);
  assert.equal(duration(best,now),10+best.hops*2+best.lastWalk);
  applyTimes(rows,'A',null,now);
  assert.ok(best.error && !best.time);
});

test('One transfer requires a shared platform in the right direction',async()=>{
  const x={...a,lines:[{id:'one'}]},y={...d,latitude:42.92,lines:[{id:'two'}]};
  const middle={...b,latitude:42.9};
  const link=second=>transfers([x,y],x,y,async id=>[{name:id,stops:id==='one'?[x,middle]:second}],mapWithLimit,new AbortController().signal);
  const routes=await link([{...middle},y]);
  assert.equal(routes.rows[0].transfer.stop.id,middle.id);
  assert.equal(routes.rows[0].hops,2);
  assert.equal((await link([y,middle])).rows.length,0);
  assert.equal((await link([{...middle,id:'opposite'},y])).rows.length,0);
});

test('Network cache works with restricted storage and respects cancellation',async()=>{
  const ctrl=new AbortController();
  assert.deepEqual(await networkData('test',async()=>[1],ctrl.signal),[1]);
  ctrl.abort();
  await assert.rejects(networkData('test',async()=>[2],ctrl.signal),{name:'AbortError'});
});
