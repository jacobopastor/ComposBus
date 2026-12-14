import {planner} from './trip.js';
import {state} from './state.js';
import {loadArrivals, clearArrivalTimer, fillOnward} from './arrivals.js';
import {distanceMeters} from './location.js';
import {mapWithLimit} from './pool.js';

import { showPosition, createMap, centerMap, renderStopMarkers } from './map.js';
import { findStops, getFavouriteIds, toggleFavourite, forgetLastStop, clearStopPreferences, saveLastSelectedStop, getLastSelectedStop } from './stops.js';
import { getActiveProvider } from './api/registry.js';
import { applyTranslations, loadLocale } from './i18n.js';

const rememberKey = 'composbus:remember-stop';
const languageKey = 'composbus:language';

function setupPrivacy() {
  const dialog = document.getElementById('privacy');
  const remember = document.getElementById('remember-stop');
  const status = document.getElementById('storage-status');
  const unavailable = () => { status.textContent = state.translate('info.blocked'); };
  if (readPreference(rememberKey) !== 'yes') {
    try { forgetLastStop(); } catch { unavailable(); }
  }
  document.querySelector('.privacy-link').onclick = () => {
    remember.checked = readPreference(rememberKey) === 'yes';
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  remember.onchange = () => {
    status.textContent = '';
    try {
      if (remember.checked) {
        localStorage.setItem(rememberKey, 'yes');
        saveLastSelectedStop(state.selectedStop);
      } else {
        localStorage.removeItem(rememberKey);
        forgetLastStop();
      }
    } catch {
      remember.checked = readPreference(rememberKey) === 'yes';
      unavailable();
    }
  };
  document.getElementById('clear-local').onclick = () => {
    if (!confirm(state.translate('info.confirm'))) return;
    try {
      clearStopPreferences();
      localStorage.removeItem(rememberKey);
      localStorage.removeItem(languageKey);
    } catch { return unavailable(); }
    location.reload();
  };
}

function readPreference(key) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function writePreference(key, value) {
  try { localStorage.setItem(key, value); }
  catch { /* The app remains usable when browser storage is disabled. */ }
}

function announce(text) {
  const node = document.getElementById('announcer');
  node.textContent = '';
  window.setTimeout(() => { node.textContent = text; }, 20);
}

function applyTheme(theme) {
  const saved = theme || 'system';
  const dark = saved === 'system'
    ? Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
    : saved === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#262d2b' : '#f5f1e8';
  const button = document.getElementById('theme-toggle');
  button.setAttribute('aria-label', state.translate('theme.toggle'));
  button.title = state.translate('theme.toggle');
  button.querySelector('span').textContent = saved === 'system' ? '◐' : dark ? '☾' : '☀';
}

function setActiveTab(tab) {
  state.activeTab = tab;
  const stops = tab === 'stops';
  document.getElementById('stops-panel').hidden = !stops;
  document.getElementById('trip-panel').hidden = tab !== 'trip';
  document.body.dataset.tab = tab;
  document.getElementById('app-view').setAttribute('aria-labelledby', 'tab-' + tab);
  if (stops) renderStopMarkers(state.stops, selectStop);
  trip.view(tab);
  document.querySelectorAll('.tab-button').forEach(button => {
    const active = button.dataset.tab === tab;
    button.tabIndex = active ? 0 : -1;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const key = tab === 'trip' ? 'trip.nav' : 'map.statusStops';
  const status = document.getElementById('map-status-text');
  status.dataset.i18n = key;
  status.textContent = state.translate(key);
}

function switchTab(tab) {
  setActiveTab(tab);
  if (tab === 'trip') {
    clearArrivalTimer();
    state.arrivalController?.abort();
  } else if (state.selectedStop && state.provider) {
    loadArrivals();
    const {longitude,latitude} = state.selectedStop;
    if (Number.isFinite(longitude) && Number.isFinite(latitude)) centerMap(longitude,latitude,16);
  }
}

function renderFavouriteStops() {
  const container = document.getElementById('favourite-stops');
  const ids = new Set(getFavouriteIds());
  const stops = state.stops.filter(stop => ids.has(String(stop.id)));
  container.replaceChildren();
  container.hidden = stops.length === 0;
  if (!stops.length) return;

  const heading = document.createElement('h3');
  heading.className = 'favourite-stops-heading';
  heading.textContent = state.translate('panel.favourites');
  container.append(heading);
  const list = document.createElement('div');
  list.className = 'favourite-stops-list';
  stops.forEach(stop => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'favourite-stop-link';
    button.textContent = stop.name;
    button.addEventListener('click', () => selectStop(stop));
    list.append(button);
  });
  container.append(list);
}

function setFavouriteButton() {
  const button = document.getElementById('favourite-toggle');
  if (!state.selectedStop) return;
  const active = getFavouriteIds().includes(String(state.selectedStop.id));
  button.setAttribute('aria-pressed', String(active));
  button.classList.toggle('is-favourite', active);
  button.querySelector('.favourite-star').textContent = active ? '★' : '☆';
  document.getElementById('favourite-label').textContent = state.translate(active ? 'panel.removeFavourite' : 'panel.addFavourite');
  button.title = state.translate(active ? 'panel.removeFavourite' : 'panel.addFavourite');
}

async function toggleLine(chip, line, stop) {
  const panel = document.getElementById('onward');
  const open = chip.getAttribute('aria-expanded') !== 'true';
  document.querySelectorAll('.stop-line-chip').forEach(node => node.setAttribute('aria-expanded', 'false'));
  panel.replaceChildren();
  if (!open) return;
  chip.setAttribute('aria-expanded', 'true');
  const body = document.createElement('div');
  panel.append(body);
  await fillOnward(body, line.id, stop);
}

function renderSelectedStop(stop) {
  document.getElementById('onward').replaceChildren();
  document.getElementById('selected-stop-name').textContent = stop.name;
  document.getElementById('selected-stop-code').textContent = stop.code || stop.id;
  const lines = document.getElementById('selected-stop-lines');
  lines.replaceChildren();
  lines.setAttribute('aria-label', state.translate('panel.lines'));
  if (stop.lines.length) {
    stop.lines.forEach(line => {
      const chip = document.createElement('button');
      chip.setAttribute('aria-controls', 'onward');
      chip.setAttribute('aria-expanded', 'false');
      chip.onclick = () => toggleLine(chip, line, stop);
      chip.className = 'stop-line-chip';
      chip.textContent = line.name;
      chip.title = line.id;
      lines.append(chip);
    });
  } else {
    const empty = document.createElement('span');
    empty.className = 'stop-lines-empty';
    empty.textContent = state.translate('panel.linesUnavailable');
    lines.append(empty);
  }
  setFavouriteButton();
}

function showSearchResults(query) {
  const list = document.getElementById('search-results');
  const feedback = document.getElementById('search-feedback');
  const results = findStops(state.stops, query);
  document.getElementById('clear-search').hidden = !query;
  list.replaceChildren();
  if (!query) {
    list.hidden = true;
    feedback.textContent = '';
    return;
  }
  list.hidden = false;
  if (!results.length) {
    const text = state.stops.length ? state.translate('search.noMatches') : state.translate('search.pending');
    const item = document.createElement('div');
    item.className = 'search-result-empty';
    item.textContent = text;
    list.append(item);
    feedback.textContent = text;
    return;
  }
  results.forEach(stop => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-result';
    button.textContent = stop.name + ' · ' + (stop.code || stop.id);
    button.addEventListener('click', () => {
      selectStop(stop);
      list.hidden = true;
    });
    list.append(button);
  });
  feedback.textContent = results.length + ' ' + state.translate('search.matches');
}

function selectStop(stop) {
  if (state.activeTab === 'trip') return;
  state.selectedStop = stop;
  document.getElementById('stop-placeholder').hidden = true;
  document.getElementById('selected-stop').hidden = false;
  document.getElementById('stop-search').value = stop.name;
  document.getElementById('clear-search').hidden = false;
  document.getElementById('search-feedback').textContent = stop.name;
  renderSelectedStop(stop);
  if (readPreference(rememberKey) === 'yes') saveLastSelectedStop(stop);
  if (Number.isFinite(stop.longitude) && Number.isFinite(stop.latitude)) centerMap(stop.longitude, stop.latitude, 16);
  announce(stop.name);
  loadArrivals();
}

function setEmptyPanelMode(mode) {
  const title = document.querySelector('.panel-message h2');
  const copy = document.querySelector('.panel-message .panel-copy');
  const feedCopy = document.querySelector('.feed-note p');
  if (mode === 'ready') {
    title.textContent = state.translate('panel.chooseStopTitle');
    copy.textContent = state.translate('panel.chooseStopCopy');
    feedCopy.textContent = state.translate('panel.feedConnected');
  } else if (mode === 'failed') {
    title.textContent = state.translate('panel.stopsUnavailable');
    copy.textContent = state.translate('panel.catalogueUnavailable');
    feedCopy.textContent = state.translate('panel.feedCopy');
  } else {
    title.textContent = state.translate('panel.pendingTitle');
    copy.textContent = state.translate('panel.pendingCopy');
    feedCopy.textContent = state.translate('panel.feedCopy');
  }
}

function connectControls() {
  document.querySelector('.primary-tabs').onkeydown = event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const first = event.key === 'Home' || (event.key !== 'End' && state.activeTab === 'stops');
    const tab = document.getElementById(first ? 'tab-trip' : 'tab-stops');
    tab.focus();
    tab.click();
  };
  document.querySelectorAll('.tab-button').forEach(button => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  const search = document.getElementById('stop-search');
  search.addEventListener('input', () => showSearchResults(search.value));
  document.getElementById('clear-search').addEventListener('click', () => {
    search.value = '';
    showSearchResults('');
    search.focus();
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.search-wrap')) document.getElementById('search-results').hidden = true;
  });
  document.getElementById('language-select').addEventListener('change', event => {
    state.localeLoader.setLocale(event.target.value);
    state.locale = event.target.value;
    state.translate = state.localeLoader.translate;
    writePreference(languageKey, event.target.value);
    applyTranslations(state.translate);
    setActiveTab(state.activeTab);
    applyTheme(document.documentElement.dataset.theme);
    setEmptyPanelMode(state.catalogueFailed ? 'failed' : state.provider ? 'ready' : 'pending');
    if (state.selectedStop) {
      renderSelectedStop(state.selectedStop);
      if (state.activeTab === 'stops') loadArrivals();
    }
    renderFavouriteStops();
  });
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    const next = document.documentElement.dataset.theme === system
      ? (system === 'dark' ? 'light' : 'dark') : 'system';

    applyTheme(next);
  });
  document.getElementById('favourite-toggle').addEventListener('click', () => {
    if (!state.selectedStop) return;
    toggleFavourite(state.selectedStop.id);
    setFavouriteButton();
    renderFavouriteStops();
  });
  document.getElementById('refresh-arrivals').addEventListener('click', () => loadArrivals());
  setupPrivacy();
  document.getElementById('locate-button').addEventListener('click', () => {
    if (state.activeTab === 'trip') return trip.locate();
    if (!navigator.geolocation) return announce(state.translate('location.unsupported'));
    navigator.geolocation.getCurrentPosition(
      position => {
        if (state.activeTab !== 'stops') return;
        showPosition(position.coords, state.translate('route.you'));
        announce(state.translate('location.centered'));
      },
      () => announce(state.translate('location.denied')),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearArrivalTimer();
      state.arrivalController?.abort();
    } else if (state.selectedStop && state.provider && state.activeTab === 'stops') {
      loadArrivals();
    }
  });
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {

    applyTheme('system');
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    const update = document.getElementById('update-app');
    const controlled = !!navigator.serviceWorker.controller;
    update.onclick = () => location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled) update.hidden = false;
    });
    const registration = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url), {
      scope: new URL('../', import.meta.url).pathname
    });
    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - lastCheck > 3600000) {
        lastCheck = Date.now();
        registration.update().catch(() => {});
      }
    });
  } catch { /* Offline installation is optional. */ }
}

const trip = planner(state, distanceMeters, mapWithLimit);

async function start() {
  const locale = await loadLocale(readPreference(languageKey) || navigator.language);
  state.localeLoader = locale;
  state.locale = locale.locale;
  state.translate = locale.translate;
  document.getElementById('language-select').value = locale.locale;
  applyTranslations(state.translate);
  applyTheme();
  connectControls();
  setActiveTab(state.activeTab);
  registerServiceWorker();
  const mapReady = createMap(trip.mapPoint);
  mapReady.then(trip.redraw);

  window.addEventListener('composbus:retry-network',()=>loadNetwork(mapReady));
  await loadNetwork(mapReady);
}

async function loadNetwork(mapReady) {
  state.catalogueFailed = false;
  state.provider = getActiveProvider();
  if (state.provider) {
    try {
      // The stop catalogue and line identifier directory are independent.
      if (navigator.onLine && !navigator.connection?.saveData) state.provider.getLines().catch(()=>{});
      state.stops = await state.provider.getStops();
      mapReady.then(() => {
        if (state.activeTab === 'stops') renderStopMarkers(state.stops, selectStop);
        trip.redraw();
        const stop = state.selectedStop;
        if (state.activeTab === 'stops' && Number.isFinite(stop?.longitude) && Number.isFinite(stop.latitude)) {
          centerMap(stop.longitude, stop.latitude, 16);
        }
      });
      // Fill the public network cache gradually without competing with initial rendering.
      if (!navigator.connection?.saveData && 'caches' in window) {
        const ids = new Set(state.stops.flatMap(stop=>stop.lines.map(line=>line.id)));
        async function warm() {
          for (const id of ids) {
            if (document.hidden || !navigator.onLine) break;
            try { await state.provider.getPaths(id); } catch { break; }
            await new Promise(resolve=>setTimeout(resolve,1500));
          }
        }
        setTimeout(warm,4000);
      }
      renderFavouriteStops();
      setEmptyPanelMode('ready');
      document.getElementById('panel-status').textContent = state.translate('panel.updated');
      const saved = readPreference(rememberKey) === 'yes' && getLastSelectedStop();
      const lastStop = saved && state.stops.find(stop => String(stop.id) === String(saved.id));
      if (lastStop) {
        if (state.activeTab === 'stops') selectStop(lastStop);
        else {
          state.selectedStop = lastStop;
          document.getElementById('stop-placeholder').hidden = true;
          document.getElementById('selected-stop').hidden = false;
          renderSelectedStop(lastStop);
        }
      }
    } catch {
      state.stops = [];
      state.provider = null;
      state.catalogueFailed = true;
      setEmptyPanelMode('failed');
      document.getElementById('panel-status').textContent = state.translate('panel.catalogueUnavailable');
    }
  }

  trip.ready();
}

start();
