export function paths(provider, line, signal) {
  return provider.getPaths(line, {signal});
}

export function onward(paths, id) {
  return paths.filter(({stops}) => stops.some((stop,i) => i < stops.length-1 && stop.id === id));
}

export async function describe(provider, stop, arrivals, pool, signal) {
  await pool(arrivals, 3, async item => {
    if (signal.aborted || item.destination || !item.lineId) return;
    item.destination = item.routeName;
    try {
      const options = onward(await paths(provider, item.lineId, signal), stop.id);
      const ends = new Set(options.map(route => route.name));
      if (ends.size === 1) item.destination = options[0].name.replace(/\s+[-–]\s+/g, ' → ');
    } catch { /* Keep the service name when routes cannot be resolved. */ }
  });
}

export function stopList(stops, title) {
  const block = document.createElement('div');
  block.className = 'itinerary';
  const heading = document.createElement('strong');
  heading.textContent = title + ' · ' + stops.length;
  block.append(heading);
  const list = document.createElement('ol');
  if (stops.length) list.tabIndex = 0;
  list.setAttribute('aria-label', heading.textContent);
  for (const stop of stops) {
    const item = document.createElement('li');
    item.textContent = stop.name + ' · ' + stop.code.padStart(3, '0');
    list.append(item);
  }
  block.append(list);
  return block;
}

export function candidatesForLine(routes, line, target, start, distance) {
  const results = [];
  for (const {stops, name} of routes) {
    // Use the next occurrence of the destination, including on circular routes.
    let end = -1;
    for (let index = stops.length - 1; index >= 0; index--) {
      const stop = stops[index];
      if (stop.id === target.id) { end = index; continue; }
      if (end < 0 || !Number.isFinite(stop.latitude) || !Number.isFinite(stop.longitude)) continue;
      const meters = distance(start, stop);
      if (!(meters <= 1000)) continue;
      const middle = stops.slice(index + 1, end);
      const key = JSON.stringify([line.id, stop.id, name, middle.map(s => s.id)]);
      const valid = onward(routes, stop.id).every(({stops: sequence}) =>
        sequence.findLastIndex(s => s.id === target.id) > sequence.findIndex(s => s.id === stop.id));
      results.push({key, stop, line:line.id, meters, walk:Math.ceil(meters / 75),
        middle, hops:end-index, valid, terminal:name.replace(/\s+[-–]\s+/g, ' → ')});
    }
  }
  return results;
}

// Compare only close alternatives. The last walk may grow by at most 100 metres.
export async function recommendArrival(nearby, origin, provider, distance, pool, signal) {
  const options = nearby.filter(row=>row.meters<=500 && row.meters<=nearby[0].meters+100);
  if (options.length<2) return null;
  const arrivalIds = new Set(options.map(({stop})=>stop.id));
  const lines = new Map();
  for (const {stop} of options) {
    for (const line of stop.lines) lines.set(line.id,line);
  }
  const choices = [];
  await pool([...lines.values()],3,async line=>{
    if (signal.aborted) return;
    let routes;
    try { routes = await paths(provider,line.id,signal); }
    catch { return; }
    for (const {stop,meters} of options) {
      if (!stop.lines.some(item=>item.id===line.id)) continue;
      for (const row of candidatesForLine(routes,line,stop,origin,distance)) {
        if (row.valid && !arrivalIds.has(row.stop.id)) choices.push({stop,lastWalk:meters,boarding:row.stop,meters:row.meters,hops:row.hops});
      }
    }
  });
  if (signal.aborted) return null;
  return choices.sort((a,b)=>a.meters-b.meters || a.hops-b.hops || a.lastWalk-b.lastWalk ||
    String(a.stop.id).localeCompare(String(b.stop.id)))[0] || null;
}
