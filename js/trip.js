import {showPosition, showJourney} from './map.js';
import {streetIndex, addresses, closestStops, localPlaces} from './places.js';
import {paths, candidatesForLine, recommendArrival, stopList} from './routes.js';

export function planner(state, find, distance, pool) {
  const el = id => document.getElementById(id);
  const t = key => state.translate('trip.' + key);
  const from = el('origin'), to = el('destination');
  let goal, origin, target, revision = 0, timer, expanded, controller;
  let streets = [], nearby = [], editing = from, recommendation, auto = false;
  const active = () => state.activeTab === 'trip';
  const label = stop => stop.name + ' · ' + stop.code;
  const listFor = field => el(field.id + '-list');
  const status = text => { el('notice').textContent = text; };
  const hint = () => {
    if (recommendation && goal && origin && editing !== from) {
      el('map-hint').textContent = t('recommended') + ' · ' + label(goal) + '. ' +
        t('boarding') + ' ' + recommendation.boarding.name + ' · ' + Math.round(recommendation.meters) + ' m ' + t('walk') + '.';
      return;
    }
    el('map-hint').textContent = t(!origin || editing === from ? 'startHint' :
      !goal ? target ? 'nearHint' : 'endHint' : 'selected') + (goal ? ' · ' + label(goal) : '');
  };

  function dismiss() {
    listFor(from).replaceChildren();
    listFor(to).replaceChildren();
  }
  function reset(refresh = false) {
    if (!refresh) {
      dismiss();
      expanded = null;
      el('routes').replaceChildren();
    }
    controller?.abort();
    clearTimeout(timer);
    revision++;
    status('');
  }
  function button(parent, title, action) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = title;
    node.onclick = action;
    parent.append(node);
    return node;
  }
  function redraw() {
    if (!active()) return;
    if (!origin) { showJourney(null,null,[]); hint(); return; }
    showJourney(origin, target || goal, goal ? [] : nearby, origin.name, target?.name || goal?.name,
      target && goal ? goal : null);
    hint();
  }
  function revealMap() {
    const next = !goal && !target ? to : el('map-hint');
    if (next === to && matchMedia('(pointer:coarse)').matches) document.activeElement?.blur();
    else next.focus({preventScroll:true});
    if (matchMedia('(max-width:900px)').matches) el('map').scrollIntoView({block:'start'});
  }
  function showNearby() {
    const container = el('nearby');
    container.replaceChildren();
    nearby = target ? closestStops(state.stops,target) : [];
    for (const [i,{stop,meters}] of nearby.entries()) {
      const row = button(container,label(stop),()=>finish(stop));
      row.setAttribute('aria-pressed',String(goal?.id === stop.id));
      const badge = document.createElement('b');
      badge.textContent = i+1;
      const length = document.createElement('small');
      length.textContent = Math.round(meters)+' m';
      row.prepend(badge);
      row.append(length);
    }
    container.hidden = !!goal || !origin;
    el('change-stop').hidden = !(origin && target && goal);
  }
  function update() {
    to.disabled = !origin;
    showNearby();
    redraw();
    if (target && !state.stops.length && !state.catalogueFailed) status(state.translate('search.pending'));
    if (state.catalogueFailed) status(state.translate('panel.catalogueUnavailable'));
    else if (origin && goal) calculate();
    else if (origin && target && auto && nearby.length && state.provider) compare();
  }
  async function compare() {
    controller?.abort();
    const id = ++revision;
    controller = new AbortController();
    const {signal} = controller;
    status(t('comparing'));
    const best = await recommendArrival(nearby,origin,state.provider,distance,pool,signal);
    if (id !== revision || signal.aborted || !active()) return;
    status('');
    if (!best || el('nearby').contains(document.activeElement)) return;
    recommendation = best;
    goal = best.stop;
    update();
  }
  function start(point) {
    reset();
    if (target && recommendation) {
      goal = recommendation = null;
      auto = true;
    }
    origin = point;
    from.value = point.name;
    editing = to;
    update();
    revealMap();
  }
  function destination(point, recommend = true) {
    reset();
    auto = recommend;
    recommendation = null;
    target = point;
    goal = null;
    editing = to;
    to.value = point.name;
    update();
    revealMap();
  }
  function finish(stop) {
    reset();
    auto = false;
    recommendation = null;
    goal = stop;
    editing = to;
    to.value = target?.name || label(stop);
    update();
    revealMap();
  }
  el('change-stop').onclick = () => destination(target,false);
  function choose(stop) {
    if (editing === from || !origin) start({...stop,name:label(stop)});
    else {
      if (goal) target = null;
      finish(stop);
    }
  }
  function mapPoint(point) {
    if (!active()) return;
    point.name = t('point') + ' · ' + point.latitude.toFixed(5) + ', ' + point.longitude.toFixed(5);
    if (!origin || editing === from) start(point);
    else destination(point);
  }
  function locate() {
    reset();
    const id = revision;
    status(t('loading'));
    const fail = () => { if (id === revision) status(t('denied')); };
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if (id === revision && active()) start({name:state.translate('route.you'),latitude:coords.latitude,longitude:coords.longitude,gps:true});
    }, fail, {timeout:10000,maximumAge:30000});
  }
  el('gps').onclick = locate;
  function placeButton(field,point) {
    return button(listFor(field),point.name,()=>field === from ? start(point) : destination(point));
  }
  function suggest(field) {
    dismiss();
    const q = field.value.trim();
    const list = listFor(field);
    if (!q) return;
    const places = localPlaces(streets,state.stops,q);
    const matches = addresses(streets,q);
    const suggestions = places.length && !matches.some(point=>point.name.toLowerCase().includes(q.toLowerCase()))
      ? [...places,...matches] : [...matches,...places];
    for (const point of suggestions) placeButton(field,point);
    for (const stop of find(state.stops,q).filter(s=>Number.isFinite(s.latitude) && Number.isFinite(s.longitude)).slice(0,5)) {
      button(list,t('stop')+' · '+label(stop),()=>choose(stop));
    }
    status(list.childElementCount ? '' : state.translate('search.noMatches'));
  }
  for (const field of [from,to]) {
    const list = listFor(field);
    field.onfocus = () => {
      if (field !== editing) { dismiss(); if (!goal) status(''); }
      editing = field;
      hint();
      if (field.value) field.select();
    };
    field.oninput = () => {
      editing = field;
      reset();
      if (field === from) {
        origin = null;
        to.disabled = true;
      } else {
        goal = target = recommendation = null;
        auto = false;
      }
      showNearby();
      redraw();
      suggest(field);
    };
    field.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && list.childElementCount) {
        event.preventDefault();
        dismiss();
      }
      if (event.key === 'ArrowDown' || event.key === 'Enter') {
        event.preventDefault();
        if (event.key === 'Enter') list.firstChild?.click();
        else list.firstChild?.focus();
      }
    };
    list.onkeydown = event => {
      if (!['ArrowDown','ArrowUp','Escape'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'Escape') { dismiss(); field.focus(); }
      else if (event.key === 'ArrowUp') (event.target.previousElementSibling || field).focus();
      else event.target.nextElementSibling?.focus();
    };
  }
  fetch(new URL('../assets/santiago.json',import.meta.url)).then(r=>r.json()).then(data=>{
    streets = streetIndex(data);
    if (active() && document.activeElement === editing && editing.value && !goal && !target) suggest(editing);
  }).catch(()=>{ streets = []; });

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
    const stops = [...new Set([recommendation?.boarding.id, ...nearest.values(), ...rows.map(row => row.stop.id)].filter(Boolean))].slice(0, 8);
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
    const preferred = row => recommendation && row.valid && row.stop.id === recommendation.boarding.id ? 0 : 1;
    status.textContent = (rows.length ? t('hint') : t('empty')) + (failed ? ' ' + t('partial') : '');
    for (const row of rows.filter(r => stops.includes(r.stop.id)).sort((a,b) => Number(!!b.time)-Number(!!a.time) || preferred(a)-preferred(b) || score(a)-score(b))) {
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
        } else redraw();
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
    if (active() && origin && goal) calculate();
    else if (active() && origin && target && auto) update();
  });
  return { choose, mapPoint, locate, redraw, ready() {
    if (!active()) return;
    update();
    if (document.activeElement === editing && !goal && !target) suggest(editing);
  }, view(tab) {
    reset();
    const search = el('stop-search');
    search.value = state.selectedStop?.name || '';
    el('search-results').hidden = true;
    el('clear-search').hidden = !search.value;
    el('search-feedback').textContent = '';
    if (tab === 'trip') {
      if (origin?.gps) from.value = origin.name = state.translate('route.you');
      editing = origin ? to : from;
      update();
    } else showJourney(null,null,[]);
  }};
}
