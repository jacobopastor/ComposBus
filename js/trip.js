import {showJourney} from './map.js';
import {streetIndex,locations} from './places.js';
import {stopList} from './routes.js';
import {directLines,connections,rank,duration,applyTimes,transfers} from './planning.js';

export function planner(state,distance,pool) {
  const el = id=>document.getElementById(id);
  const t = key=>state.translate('trip.'+key);
  const from = el('origin'), to = el('destination'), panel = el('routes');
  const active = ()=>state.activeTab==='trip';
  const listFor = field=>el(field.id+'-list');
  const status = text=>{ el('notice').textContent = text; };
  const narrow = ()=>matchMedia('(max-width:900px)').matches;
  const walk = metres=>Math.round(metres)+' m · ≈ '+Math.ceil(metres/75)+' min '+t('walk');
  const name = stop=>stop.name+' ('+stop.code.padStart(3,'0')+')';
  let origin, destination, editing=from, streets=[], run, timer, slow, limit;
  let rows=[], expanded=null, more=false, partial=false, waiting=false;

  function dismiss() {
    listFor(from).replaceChildren();
    listFor(to).replaceChildren();
  }
  function cancel() {
    run?.abort();
    clearTimeout(timer);
    clearTimeout(slow);
    clearTimeout(limit);
  }
  function reset() {
    cancel();
    dismiss();
    expanded=null;
    more=partial=waiting=false;
    rows=[];
    panel.replaceChildren();
    el('more').hidden=el('retry').hidden=el('walk-tip').hidden=true;
    status('');
  }
  function hint() {
    to.disabled=!origin;
    el('swap').disabled=!(origin && destination);
    el('map-hint').textContent=t(!origin || editing===from ? 'startHint' : destination ? 'diagram' : 'endHint');
  }
  function redraw() {
    if (!active()) return;
    showJourney(origin,origin ? destination : null,rows.find(r=>r.key===expanded));
  }
  function button(parent,title,action) {
    const node=document.createElement('button');
    node.type='button';
    node.textContent=title;
    node.onclick=action;
    parent.append(node);
    return node;
  }
  function pick(field,point) {
    reset();
    if (field===from) origin=point;
    else destination=point;
    field.value=point.name;
    editing=to;
    update();
    if (!destination && !matchMedia('(pointer:coarse)').matches) to.focus({preventScroll:true});
    else el('map-hint').focus({preventScroll:true});
    if (narrow()) el('map').scrollIntoView({block:'start'});
  }
  function mapPoint(point) {
    if (!active()) return;
    point.name=t('point')+' · '+point.latitude.toFixed(5)+', '+point.longitude.toFixed(5);
    pick(!origin ? from : editing,point);
  }
  function locate() {
    cancel();
    dismiss();
    const task=run=new AbortController();
    status(t('loading'));
    const fail=()=>{if (!task.signal.aborted) {status(t('denied'));el('retry').hidden=!destination;}};
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if (!task.signal.aborted && active()) pick(from,{name:state.translate('route.you'),latitude:coords.latitude,longitude:coords.longitude,gps:true});
    },fail,{timeout:10000,maximumAge:0});
  }
  el('gps').onclick=locate;
  el('swap').onclick=()=>{
    if (!(origin && destination)) return;
    reset();
    [origin,destination]=[destination,origin];
    from.value=origin.name;
    to.value=destination.name;
    editing=to;
    update();
  };
  function suggest(field) {
    dismiss();
    const q=field.value.trim();
    if (!q) return;
    const points=locations(streets,state.stops,q);
    for (const point of points) button(listFor(field),point.name,()=>pick(field,point));
    status(points.length ? '' : state.translate('search.noMatches'));
  }
  for (const field of [from,to]) {
    const list=listFor(field);
    field.onfocus=()=>{
      if (field!==editing) dismiss();
      editing=field;
      hint();
      if (field.value) field.select();
    };
    field.oninput=()=>{
      reset();
      editing=field;
      if (field===from) origin=null;
      else destination=null;
      hint();
      redraw();
      suggest(field);
    };
    field.onkeydown=event=>{
      if (event.isComposing) return;
      if (event.key==='Escape' && list.childElementCount) {
        event.preventDefault();
        dismiss();
      }
      if (event.key==='ArrowDown' || event.key==='Enter') {
        event.preventDefault();
        if (event.key==='Enter') list.firstChild?.click();
        else list.firstChild?.focus();
      }
    };
    list.onkeydown=event=>{
      if (!['ArrowDown','ArrowUp','Escape'].includes(event.key)) return;
      event.preventDefault();
      if (event.key==='Escape') {dismiss();field.focus();}
      else if (event.key==='ArrowUp') (event.target.previousElementSibling || field).focus();
      else event.target.nextElementSibling?.focus();
    };
  }
  function resuggest() {
    if (active() && document.activeElement===editing && editing.value && !(editing===from ? origin : destination)) suggest(editing);
  }
  fetch(new URL('../assets/santiago.json',import.meta.url)).then(r=>r.json()).then(data=>{
    streets=streetIndex(data);
    resuggest();
  }).catch(()=>{streets=[];});

  function update() {
    hint();
    redraw();
    if (!origin || !destination) {
      if (state.catalogueFailed) {
        status(state.translate('panel.catalogueUnavailable'));
        el('retry').hidden=false;
      }
      return;
    }
    const metres=distance(origin,destination);
    if (metres<10) {
      status(t('same'));
      return;
    }
    if (metres<1000) {
      el('walk-tip').hidden=false;
      el('walk-tip').textContent=t('short')+' · '+walk(metres);
    }
    if (state.catalogueFailed) {
      status(state.translate('panel.catalogueUnavailable'));
      el('retry').hidden=false;
    } else if (!state.stops.length) status(state.translate('search.pending'));
    else calculate();
  }

  function render() {
    const now=Date.now();
    const options=rank(rows,now);
    const onFoot=distance(origin,destination);
    const shorter=onFoot<1000 && options.length && Math.ceil(onFoot/75)<=duration(options[0],now);
    if (onFoot<1000) el('walk-tip').textContent=t(shorter?'walkFirst':'short')+' · '+walk(onFoot);
    const current=panel.contains(document.activeElement) ? document.activeElement : null;
    const scroll=panel.scrollTop;
    const nodes=new Map([...panel.children].map(node=>[node.dataset.key,node]));
    // Do not move an open or focused itinerary when a prediction arrives.
    const pinned=expanded || current?.closest('.trip-option')?.dataset.key;
    if (pinned && nodes.has(pinned)) {
      const index=options.findIndex(row=>row.key===pinned);
      const row=rows.find(item=>item.key===pinned);
      if (row) {
        if (index!==-1) options.splice(index,1);
        options.splice([...nodes.keys()].indexOf(pinned),0,row);
      }
    }
    const shown=more ? options : options.slice(0,3);
    const keep=new Set();
    for (const [i,row] of shown.entries()) {
      let box=nodes.get(row.key);
      if (!box) {
        box=document.createElement('div');
        box.className='trip-option';
        box.dataset.key=row.key;
        const card=button(box,row.line+' · '+name(row.stop),()=>{
          expanded=expanded===row.key ? null : row.key;
          render();
          redraw();
          if (expanded && narrow()) el('map').scrollIntoView({block:'start'});
        });
        const detail=document.createElement('span');
        detail.textContent=walk(row.meters)+' · '+(row.valid ? row.terminal : t('check'));
        card.append(detail);
        if (row.transfer) {
          const change=document.createElement('span');
          change.textContent=t('transfer')+' · '+name(row.transfer.stop)+' → '+row.transfer.line+' · '+row.transfer.terminal;
          card.append(change);
        }
        const end=document.createElement('span');
        end.textContent=t('to')+' · '+name(row.goal)+' · '+walk(row.last);
        const time=document.createElement('strong');
        time.className='journey-time';
        const label=document.createElement('span');
        label.className='journey-label';
        card.append(end,time,label);
        const list=stopList(row.middle,state.translate('route.middle'));
        if (row.transfer) {
          const item=list.querySelectorAll('li')[row.middle.findIndex(stop=>stop.id===row.transfer.stop.id)];
          item.textContent+=' · '+t('transfer')+' → '+row.transfer.line;
          item.className='trip-destination';
        }
        const final=document.createElement('strong');
        final.className='trip-destination';
        final.textContent=state.translate('route.destination')+' · '+name(row.goal);
        list.append(final);
        box.append(list);
      }
      keep.add(box);
      const card=box.firstElementChild;
      card.setAttribute('aria-expanded',String(row.key===expanded));
      card.nextElementSibling.hidden=row.key!==expanded;
      const eta=row.time ? new Date(row.time).toLocaleTimeString(state.locale,
        {timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'}) :
        !row.valid ? t('check') : row.error || row.skipped ? t('noTime') : !row.checked && waiting ? t('times') : t('none');
      card.querySelector('strong').textContent=eta;
      card.querySelector('.journey-label').textContent=(i===0&&!pinned&&!shorter&&row.valid ? t('recommended')+' · ' : '')+
        (row.time ? row.transfer ? t('connectionTime') : t('total') : t('withoutWait'))+' ≈ '+duration(row,now)+' min';
      if (panel.children[i]!==box) panel.insertBefore(box,panel.children[i] || null);
    }
    for (const node of nodes.values()) if (!keep.has(node)) node.remove();
    if (current?.isConnected && document.activeElement!==current) current.focus({preventScroll:true});
    panel.scrollTop=scroll;
    el('more').hidden=options.length<=3;
    el('more').textContent=t(more?'less':'more');
    el('more').setAttribute('aria-expanded',String(more));
  }
  el('more').onclick=()=>{
    more=!more;
    if (!more) {expanded=null;redraw();}
    render();
    if (more) panel.children[3]?.firstElementChild.focus();
    else panel.scrollTop=0;
  };
  el('retry').onclick=()=>{
    if (state.catalogueFailed) {
      el('retry').hidden=true;
      status(state.translate('search.pending'));
      window.dispatchEvent(new Event('composbus:retry-network'));
      return;
    }
    if (origin && destination) {reset();update();}
  };

  function progress(task,text) {
    clearTimeout(slow);
    status(t(text));
    slow=setTimeout(()=>{if (!task.signal.aborted) status(t('slow'));},3000);
  }
  async function calculate() {
    cancel();
    const task=run=new AbortController();
    const {signal}=task;
    progress(task,'comparing');
    const deadline=setTimeout(()=>{
      if (signal.aborted) return;
      task.abort();
      partial=true;
      if (rows.length) refresh();
      else {status(t('partial'));el('retry').hidden=false;}
    },15000);
    signal.addEventListener('abort',()=>clearTimeout(deadline),{once:true});
    limit=setTimeout(()=>{
      // A cold cache can take longer. Do not discard useful late network data.
      if (rows.length) {
        task.abort();
        partial=true;
        refresh();
      } else {
        status(t('slow'));
        el('retry').hidden=false;
      }
    },6000);
    const groups=directLines(state.stops,origin,destination);
    const unique=new Map();
    waiting=true;
    const start=origin;
    await pool(groups,3,async group=>{
      if (signal.aborted) return;
      try {
        const routes=await state.provider.getPaths(group.line.id,{signal});
        if (signal.aborted) return;
        for (const row of connections(routes,group,start)) unique.set(row.key,row);
        rows=[...unique.values()];
        render();
      } catch {if (!signal.aborted) partial=true;}
    });
    if (signal.aborted) return;
    if (!rows.length && !partial && distance(origin,destination)>1000) {
      status(t('checkingTransfer'));
      const linked=await transfers(state.stops,start,destination,(line,signal)=>state.provider.getPaths(line,{signal}),pool,signal);
      if (signal.aborted) return;
      rows=linked.rows;
      partial ||= linked.partial;
    }
    clearTimeout(deadline);
    clearTimeout(slow);
    clearTimeout(limit);
    if (!rows.length) {
      status(t(partial?'partial':'empty'));
      el('retry').hidden=!partial;
      return;
    }
    refresh();
  }
  async function refresh() {
    cancel();
    const task=run=new AbortController();
    const {signal}=task;
    const ids=new Set(rank(rows).filter(r=>r.valid).map(r=>r.stop.id));
    const selected=[...ids].slice(0,8);
    waiting=true;
    for (const row of rows) {
      row.time=null;
      row.error=false;
      row.checked=!selected.includes(row.stop.id);
      row.skipped=row.checked;
    }
    progress(task,'times');
    render();
    const finish=failed=>{
      clearTimeout(slow);
      clearTimeout(limit);
      waiting=false;
      status([partial?t('partial'):'',failed?t('unavailable'):''].filter(Boolean).join(' '));
      el('retry').hidden=!(partial||failed);
      render();
      timer=setTimeout(()=>{if (active()&&!document.hidden) refresh();},60000);
    };
    limit=setTimeout(()=>{
      task.abort();
      for (const row of rows) if (!row.checked) row.error=true;
      finish(true);
    },6000);
    await pool(selected,3,async id=>{
      if (signal.aborted) return;
      try {
        const data=await state.provider.getArrivals(id,{signal});
        if (!signal.aborted) applyTimes(rows,id,data.arrivals);
      } catch { if (!signal.aborted) applyTimes(rows,id,null); }
      if (!signal.aborted) render();
    });
    if (!signal.aborted) finish(rows.some(row=>row.error));
  }
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) cancel();
    else if (active() && origin && destination) {
      if (rows.length && !partial && !waiting) refresh();
      else {reset();update();}
    }
  });
  return {mapPoint,locate,redraw,ready(){
    if (active()) { status(''); update(); resuggest(); }
  },view(tab){
    reset();
    const search=el('stop-search');
    search.value=state.selectedStop?.name || '';
    el('search-results').hidden=true;
    el('clear-search').hidden=!search.value;
    el('search-feedback').textContent='';
    if (tab!=='trip') {showJourney(null,null);return;}
    for (const [field,point] of [[from,origin],[to,destination]]) {
      if (point?.gps) field.value=point.name=state.translate('route.you');
    }
    editing=origin ? to : from;
    update();
  }};
}
