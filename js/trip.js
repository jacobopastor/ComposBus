import {showPosition, clearBoarding} from './map.js';
import {paths, candidatesForLine, stopList} from './routes.js';
export function planner(state, find, distance, pool) {
  const el = id => document.getElementById(id);
  const t = key => state.translate('trip.' + key);
  const input = el('origin');
  const search = el('stop-search');
  let goal, origin, revision = 0, timer;
  let expanded, controller;
  function reset(refresh = false) {
    if (!refresh) {
      expanded = null;
      clearBoarding();
    }
    controller?.abort();
    clearTimeout(timer);
    revision++;
    if (!refresh) el('routes').replaceChildren();
    el('notice').textContent = '';
  }
  function button(parent, title, action) {
    const node = document.createElement('button');
    node.textContent = title;
    node.onclick = action;
    parent.append(node);
    return node;
  }
  function draw() {
    el('goal').textContent = goal ? goal.name + ' · ' + goal.code : t('choose');
    el('gps').disabled = !goal;
    input.disabled = !goal;
  }
  function choose(stop) {
    reset();
    goal = stop;
    search.value = stop.name;
    el('search-results').hidden = true;
    el('search-feedback').textContent = stop.name;
    el('clear-search').hidden = false;
    draw();
    if (origin) calculate();
    if (matchMedia('(max-width:900px)').matches) el('trip-panel').scrollIntoView({block:'nearest'});
  }
  input.oninput = () => {
    reset();
    origin = null;
    const list = el('choices');
    list.replaceChildren();
    for (const stop of find(state.stops, input.value)) {
      button(list, stop.name + ' · ' + stop.code, () => {
        origin = stop;
        input.value = stop.name;
        list.replaceChildren();
        calculate();
      });
    }
    if (input.value && !list.childElementCount) list.textContent = state.translate('search.noMatches');
  };
  el('gps').onclick = () => {
    reset();
    const id = revision;
    origin = null;
    input.value = '';
    el('choices').replaceChildren();
    el('notice').textContent = t('loading');
    const fail = () => { if (id === revision) el('notice').textContent = t('denied'); };
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(position => {
      if (id !== revision) return;
      origin = position.coords;
      showPosition(origin, state.translate('route.you'));
      if (!document.hidden) calculate();
    }, fail, {timeout: 10000, maximumAge: 30000});
  };
  async function calculate() {
    reset(true);
    controller = new AbortController();
    const {signal} = controller;
    const id = revision;
    const target = goal, start = origin;
    const status = el('notice');
    status.textContent = t('loading');
    const candidates = new Map();
    let failed = false;
    await pool(target.lines, 3, async line => {
      try {
        if (signal.aborted) return;
        const all = await paths(state.provider, line.id, signal);
        for (const row of candidatesForLine(all, line, target, start, distance)) candidates.set(row.key, row);
      } catch { failed = true; }
    });
    if (signal.aborted || revision !== id) return;
    const rows = [...candidates.values()].sort((a,b) => a.meters-b.meters);
    // Check the closest stop on each line before additional stops on the same line.
    const nearest = new Map();
    for (const row of rows) if (!nearest.has(row.line)) nearest.set(row.line, row.stop.id);
    const stops = [...new Set([...nearest.values(), ...rows.map(row => row.stop.id)])].slice(0, 8);
    await pool(stops, 3, async stopId => {
      if (revision !== id) return;
      try {
        const {arrivals} = await state.provider.getArrivals(stopId, {signal});
        for (const row of rows.filter(r => r.stop.id === stopId && r.valid)) {
          row.time = arrivals.filter(a => a.lineId === row.line && a.arrivalAt >= Date.now() + row.walk*60000)
            .sort((a,b) => a.arrivalAt-b.arrivalAt)[0]?.arrivalAt;
        }
      } catch { failed = true; }
    });
    if (revision !== id) return;
    // Rank by expected boarding plus a rough two minutes per remaining stop.
    el('routes').replaceChildren();
    const score = row => row.time ? row.time / 60000 + row.hops * 2 : 1e12 + row.meters;
    status.textContent = (rows.length ? t('hint') : t('empty')) + (failed ? ' ' + t('partial') : '');
    for (const row of rows.filter(r => stops.includes(r.stop.id)).sort((a,b) => score(a)-score(b))) {
      const key = row.key;
      const list = stopList(row.middle, state.translate('route.middle'));
      const destination = document.createElement('strong');
      destination.className = 'trip-destination';
      destination.textContent = state.translate('route.destination') + ' · ' + target.name +
        ' (' + target.code.padStart(3, '0') + ')';
      list.append(destination);
      const card = button(el('routes'), row.line + ' · ' + row.stop.name + ' (' + row.stop.code.padStart(3, '0') + ')', () => {
        const open = list.hidden;
        expanded = open ? key : null;
        for (const other of el('routes').querySelectorAll('button')) {
          other.setAttribute('aria-expanded', String(open && other === card));
          other.nextElementSibling.hidden = other !== card || !open;
        }
        if (open) {
          showPosition(start, start.name || state.translate('route.you'), row.stop);
          if (matchMedia('(max-width:900px)').matches) el('map').scrollIntoView({block:'center'});
        } else clearBoarding();
      });
      const detail = document.createElement('span');
      detail.textContent = Math.round(row.meters) + ' m · ≈ ' + row.walk + ' min ' + t('walk') +
        ' · ' + (row.valid ? row.terminal : t('check'));
      const time = document.createElement('strong');
      time.textContent = row.time ? new Date(row.time).toLocaleTimeString(state.locale,
        {timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'}) : t('none');
      card.append(detail, time);
      list.hidden = expanded !== key;
      card.setAttribute('aria-expanded', String(!list.hidden));
      card.after(list);
    }
    if (rows.length || failed) timer = setTimeout(() => {
      if (!document.hidden) calculate();
    }, 60000);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timer); controller?.abort(); return; }
    if (state.activeTab === 'trip' && goal && origin) calculate();
  });
  function clearGoal() {
    if (state.activeTab !== 'trip') return;
    reset();
    goal = null;
    draw();
  }
  search.addEventListener('input', clearGoal);
  el('clear-search').addEventListener('click', clearGoal);
  return { choose, view(tab) {
    reset();
    const active = tab === 'trip';
    search.value = (active ? goal : state.selectedStop)?.name || '';
    el('search-results').hidden = true;
    el('clear-search').hidden = !search.value;
    el('search-feedback').textContent = '';
    search.placeholder = active ? t('choose') : state.translate('search.placeholder');
    if (active) {
      draw();
      if (goal && origin) calculate();
    }
  }};
}
