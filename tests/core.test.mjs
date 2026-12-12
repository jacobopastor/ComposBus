import test from 'node:test';
import assert from 'node:assert/strict';
import {estimatePositions} from '../js/buses.js';
import {distanceMeters} from '../js/location.js';
import {RequestCache} from '../js/api/cache.js';
import {SantiagoProvider, toArrivalTime} from '../js/api/santiago.js';
import {candidatesForLine} from '../js/routes.js';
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
