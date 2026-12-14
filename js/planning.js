import {candidatesForLine} from './routes.js';
import {distanceMeters} from './location.js';

export function directLines(stops, origin, destination) {
  const starts = new Map(), lines = new Map();
  for (const stop of stops) {
    if (![stop.longitude,stop.latitude].every(Number.isFinite)) continue;
    const metres = distanceMeters(origin,stop);
    if (metres>1000) continue;
    for (const {id} of stop.lines) starts.set(id,Math.min(starts.get(id) ?? Infinity,metres));
  }
  for (const stop of stops) {
    if (![stop.longitude,stop.latitude].every(Number.isFinite)) continue;
    const last = distanceMeters(stop,destination);
    if (last>500) continue;
    for (const line of stop.lines) {
      if (!starts.has(line.id)) continue;
      if (!lines.has(line.id)) lines.set(line.id,{line,ends:[],first:starts.get(line.id)});
      lines.get(line.id).ends.push({stop,last});
    }
  }
  return [...lines.values()].sort((a,b)=>a.first-b.first);
}

export function connections(routes, group, origin) {
  const rows = [];
  for (const {stop:goal,last} of group.ends) {
    for (const row of candidatesForLine(routes,group.line,goal,origin,distanceMeters)) {
      if (row.stop.id===goal.id || row.middle.some(s=>!Number.isFinite(s.latitude)||!Number.isFinite(s.longitude))) continue;
      rows.push({...row,goal,last,lastWalk:Math.ceil(last/75),key:goal.id+'-'+row.key});
    }
  }
  return rows;
}

// Two minutes per stop is a rough travel estimate, not a scheduled arrival.
export function duration(row,now) {
  const untilBus = row.time ? Math.max(row.walk,Math.ceil((row.time-now)/60000)) : row.walk;
  return untilBus + row.hops*2 + row.lastWalk;
}

export function rank(rows, now = Date.now()) {
  const score = row => duration(row,now) + row.walk + row.lastWalk/2 +
    (row.valid ? 0 : 20) + (row.time ? 0 : 6);
  const compare = (a,b)=>Number(!!b.time)-Number(!!a.time);
  const ordered = [...rows].sort((a,b)=>compare(a,b) || score(a)-score(b) || a.meters-b.meters ||
    a.last-b.last || a.key.localeCompare(b.key));
  const options = new Map();
  for (const row of ordered) {
    const key = JSON.stringify([row.line,row.terminal,row.transfer?.line,row.goal.id]);
    if (!options.has(key)) options.set(key,row);
  }
  const seen = new Set(), first = [], rest = [];
  for (const row of options.values()) {
    (seen.has(row.line) ? rest : first).push(row);
    seen.add(row.line);
  }
  return first.concat(rest);
}

export function applyTimes(rows, id, arrivals, now=Date.now()) {
  for (const row of rows) {
    if (row.stop.id!==id || !row.valid) continue;
    row.checked = true;
    row.error = !arrivals;
    row.time = arrivals?.filter(a=>a.lineId===row.line && a.arrivalAt>=now+row.walk*60000)
      .sort((a,b)=>a.arrivalAt-b.arrivalAt)[0]?.arrivalAt;
  }
}

// Only transfer at the same stop ID. Opposite platforms can require a road crossing.
export async function transfers(stops,origin,destination,getPaths,pool,signal) {
  const starts=new Set(), ends=new Set();
  for (const stop of stops) {
    if (![stop.longitude,stop.latitude].every(Number.isFinite)) continue;
    if (distanceMeters(origin,stop)<=1000) stop.lines.forEach(line=>starts.add(line.id));
    if (distanceMeters(destination,stop)<=500) stop.lines.forEach(line=>ends.add(line.id));
  }
  if (!starts.size || !ends.size) return {rows:[],partial:false};
  const first=new Map(), second=new Map();
  let partial=false;
  await pool([...new Set([...starts,...ends])],3,async line=>{
    if (signal.aborted) return;
    let paths;
    try { paths=await getPaths(line,signal); }
    catch { partial=true; return; }
    for (const route of paths) {
      const sequence=route.stops;
      for (let i=0;i<sequence.length-1;i++) {
        const stop=sequence[i];
        if (!Number.isFinite(stop.latitude)||!Number.isFinite(stop.longitude)) continue;
        const meters=distanceMeters(origin,stop);
        for (let j=i+1;j<sequence.length;j++) {
          const goal=sequence[j];
          if (!Number.isFinite(goal.latitude)||!Number.isFinite(goal.longitude)) break;
          if (stop.id===goal.id) continue;
          const last=distanceMeters(destination,goal);
          const save=(table,id,cost)=>{
            if (!table.has(id)) table.set(id,new Map());
            const options=table.get(id);
            if (options.has(line) && options.get(line).cost<=cost) return;
            options.set(line,{line,stop,goal,meters,last,cost,hops:j-i,
              terminal:route.name,middle:sequence.slice(i+1,j)});
          };
          if (starts.has(line) && meters<=1000) save(first,goal.id,meters/75+(j-i)*2);
          if (ends.has(line) && last<=500) save(second,stop.id,last/75+(j-i)*2);
        }
      }
    }
  });
  const rows=[];
  for (const [id,options] of first) {
    if (!second.has(id)) continue;
    for (const a of options.values()) for (const b of second.get(id).values()) {
      if (a.line===b.line || a.stop.id===b.goal.id) continue;
      const middle=[...a.middle,a.goal,...b.middle];
      const ids=[a.stop,...middle,b.goal].map(s=>s.id);
      if (new Set(ids).size!==ids.length) continue;
      rows.push({...a,transfer:b,goal:b.goal,last:b.last,middle,valid:true,hops:a.hops+b.hops,
        walk:Math.ceil(a.meters/75),lastWalk:Math.ceil(b.last/75),key:JSON.stringify([a.line,b.line,id,ids])});
    }
  }
  return {rows,partial};
}
