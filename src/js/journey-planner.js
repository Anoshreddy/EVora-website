import { initDashShell } from './dash-shell.js';
import { fetchVehicles } from './onboarding.js';
import { JOURNEY_CONFIG, getCapabilities, searchPlaces, planJourney, mountMap } from './journey-config.js';
import {
  REAL_WORLD_RANGE_FACTOR, normalizeVehicle, missingSpecs,
  estimateDrivableRange, energyOnboardKwh, assessReachability,
} from './journey-vehicle.js';

// ============================================================
// EVora — Journey Planner
//
// REAL: the vehicle list (Supabase `vehicles`), the vehicle specs shown,
// battery/range arithmetic from those specs, validation, and rendering of
// whatever a connected planning service returns.
//
// NOT CONNECTED (until configured in journey-config.js): geocoding,
// route calculation, charging-station data, restaurants/cafes along the
// route, and the interactive map. While they are off, the page says so
// and shows no distances, times, stops or costs.
// ============================================================

const VEHICLE_KEY = 'evora:journey:vehicle-id';
const MIN_ARRIVAL_DEFAULT = JOURNEY_CONFIG.defaultMinArrivalPercent;

const STRATEGY_HELP = {
  fastest: 'Shortest total travel time, even if that means more or longer charging stops.',
  balanced: 'A mix of travel time and number of stops.',
  min_stops: 'Fewest stops, with longer charges at each.',
};
const TYPE_LABEL = { direct: 'Direct Ride', full: 'Full Journey' };
const ROUTE_KIND_LABEL = { fastest: 'Fastest', fewest_stops: 'Fewest Stops', lowest_cost: 'Lowest Estimated Cost' };
const POI_LABEL = { restaurant: 'Restaurant', cafe: 'Cafe', rest_stop: 'Rest stop' };

const els = {};
const state = {
  user: null,
  vehicles: [],
  vehicleId: '',
  battery: { value: JOURNEY_CONFIG.defaultBatteryPercent, confirmed: false },
  departure: { value: JOURNEY_CONFIG.defaultBatteryPercent, linked: true },
  origin: { place: null },
  destination: { place: null },
  submitAttempted: false,
  planning: false,
  resultsShown: false,
  result: null,
  selectedRouteId: null,
  request: null,
  stopChoices: {},
  map: null,
};

// ---------- tiny helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmtKm = (n) => `${Math.round(n).toLocaleString('en-IN')} km`;
const fmtInr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const fmtPct = (n) => (n === null || n === undefined ? '—' : `${Math.round(n)}%`);
function fmtDuration(min) {
  const total = Math.round(min);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
const getVehicle = () => state.vehicles.find((v) => v.id === state.vehicleId) || null;
const journeyType = () => document.querySelector('input[name="journeyType"]:checked')?.value || 'direct';
const strategy = () => document.querySelector('input[name="chargingStrategy"]:checked')?.value || 'balanced';
const locText = (side) => (side === 'origin' ? els.origin : els.destination).value.trim();

function setFill(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`);
}

function cacheEls() {
  [
    'plannerStatus', 'plannerStatusIcon', 'plannerStatusTitle', 'plannerStatusText', 'plannerStatusActions',
    'plannerRoot', 'formSummary', 'glanceVehicle', 'glanceBattery',
    'vehicleSelect', 'vehicleError', 'vehicleSummary', 'vehicleSummaryName', 'vehicleSummarySub',
    'vehicleSummaryStats', 'vehicleSummaryNote',
    'currentBattery', 'batteryOut', 'batterySub', 'batteryConfirmBtn', 'batteryConfirmed',
    'batteryConfirmedText', 'batteryError',
    'swapLocations', 'locationHint',
    'prefsToggle', 'prefsBody', 'departureBattery', 'departureBatteryOut', 'departureHint', 'departureReset',
    'minArrivalBattery', 'minArrivalBatteryOut', 'strategyHelp', 'rangeCheck',
    'planError', 'planJourneyBtn', 'planJourneyLabel',
    'mapCanvas', 'mapPlaceholder',
    'plannerResults', 'resultsSub', 'staleNotice', 'resultsBody',
  ].forEach((id) => { els[id] = $(id); });
  els.origin = $('journeyOrigin');
  els.destination = $('journeyDestination');
  els.originError = $('originError');
  els.destError = $('destError');
  els.originStatus = $('originStatus');
  els.destStatus = $('destStatus');
  els.originList = $('originList');
  els.destList = $('destList');
  els.form = els.plannerRoot;
}

// ============================================================
// Status panel (loading / empty / database error / auth error)
// ============================================================
const ICONS = {
  loading: '<span class="planner-spinner" aria-hidden="true"></span>',
  empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13.5 4.6 8.8A2 2 0 0 1 6.5 7.5h11a2 2 0 0 1 1.9 1.3l1.6 4.7"/><rect x="2.5" y="13.5" width="19" height="5" rx="1.5"/><circle cx="7" cy="18.5" r="1.6"/><circle cx="17" cy="18.5" r="1.6"/></svg>',
  error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.2h.01"/></svg>',
};
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function showStatus(kind, error) {
  const copy = {
    loading: { icon: 'loading', title: 'Loading your vehicles…', text: 'Getting your saved EVs so the planner can use their real specifications.', actions: '' },
    empty: {
      icon: 'empty', title: 'Add a vehicle to get started',
      text: 'Journey planning uses your vehicle’s range and charging details to line up stops along the way. Add your first EV to unlock the planner.',
      actions: `<a href="vehicles.html" class="btn-text">Add Your First EV ${ARROW}</a>`,
    },
    error: {
      icon: 'error', title: 'We couldn’t load your vehicles',
      text: 'Something went wrong while reading your saved EVs. Your vehicles are not affected. Try again in a moment.',
      actions: '<button type="button" class="btn-ghost btn-inline" data-status-retry>Try again</button>',
    },
    auth: {
      icon: 'error', title: 'Sign in again to continue',
      text: 'Your session has expired or couldn’t be verified, so your vehicles can’t be loaded.',
      actions: `<a href="signin.html" class="btn-text">Go to sign in ${ARROW}</a>`,
    },
  }[kind];

  els.plannerStatus.dataset.state = kind;
  els.plannerStatusIcon.innerHTML = ICONS[copy.icon];
  els.plannerStatusTitle.textContent = copy.title;
  els.plannerStatusText.textContent = copy.text;
  els.plannerStatusActions.innerHTML = copy.actions;
  els.plannerStatus.hidden = false;
  els.plannerRoot.hidden = true;
  if (kind === 'error' && error) {
    console.error('[journey-planner] vehicles failed to load:', error);
    const code = error.code || error.status;
    if (code) {
      const detail = document.createElement('p');
      detail.className = 'planner-status-detail';
      detail.textContent = `Error code: ${code}`;
      els.plannerStatusActions.appendChild(detail);
    }
    els.plannerStatusActions.querySelector('[data-status-retry]')?.addEventListener('click', loadVehicles);
  }
}

// ============================================================
// Vehicles
// ============================================================
async function loadVehicles() {
  showStatus('loading');
  const res = await fetchVehicles(state.user.id);
  if (res.status === 'auth') return showStatus('auth', res.error);
  if (res.status === 'error') return showStatus('error', res.error);
  if (!res.vehicles.length) return showStatus('empty');

  state.vehicles = res.vehicles.map(normalizeVehicle);
  enterReady();
}

function readSavedVehicleId() {
  try { return localStorage.getItem(VEHICLE_KEY) || ''; } catch { return ''; }
}
function saveVehicleId(id) {
  try { localStorage.setItem(VEHICLE_KEY, id); } catch { /* storage unavailable */ }
}

function enterReady() {
  els.plannerStatus.hidden = true;
  els.plannerRoot.hidden = false;
  const stillThere = (id) => state.vehicles.some((v) => v.id === id);
  const remembered = readSavedVehicleId();
  const initial = stillThere(state.vehicleId) ? state.vehicleId
    : stillThere(remembered) ? remembered
    : (state.vehicles.find((v) => v.isPrimary) || state.vehicles[0]).id;

  els.vehicleSelect.innerHTML = state.vehicles
    .map((v) => `<option value="${esc(v.id)}">${esc([v.name, v.subtitle].filter(Boolean).join(' — '))}</option>`)
    .join('');
  selectVehicle(initial, { user: false });
  renderBattery();
  renderStrategyHelp();
  renderLocationMode();
}

function selectVehicle(id, { user }) {
  const changed = id !== state.vehicleId;
  state.vehicleId = id;
  els.vehicleSelect.value = id;
  saveVehicleId(id);
  if (user && changed) {
    // A different car has a different charge level: ask again.
    state.battery.confirmed = false;
    updateField('vehicle');
    updateField('battery');
  }
  renderVehicle();
  renderBattery();
}

function specValue(text, unit) {
  return text === null || text === undefined
    ? '<span class="is-missing">Not specified</span>'
    : `${esc(text)}${unit ? ` <small>${unit}</small>` : ''}`;
}

function renderVehicle() {
  const v = getVehicle();
  if (!v) { els.vehicleSummary.hidden = true; return; }
  els.vehicleSummaryName.textContent = v.name;
  els.vehicleSummarySub.textContent = v.subtitle;
  const stats = [
    ['Battery capacity', specValue(v.batteryKwh, 'kWh')],
    ['Estimated range', specValue(v.rangeKm, 'km')],
    ['Connector', specValue(v.connector)],
    ['Max DC charging', specValue(v.maxDcKw, 'kW')],
  ];
  els.vehicleSummaryStats.innerHTML = stats
    .map(([label, value]) => `<div class="vehicle-summary-stat"><dt>${label}</dt><dd>${value}</dd></div>`)
    .join('');
  const missing = missingSpecs(v);
  els.vehicleSummaryNote.hidden = !missing.length;
  if (missing.length) {
    els.vehicleSummaryNote.textContent = `This vehicle has no saved ${missing.join(', ')}, so those details can’t be used for planning.`;
  }
  els.vehicleSummary.hidden = false;
}

// ============================================================
// Battery + preferences
// ============================================================
function renderBattery() {
  const v = getVehicle();
  const { value, confirmed } = state.battery;
  els.currentBattery.value = value;
  setFill(els.currentBattery);
  els.currentBattery.setAttribute('aria-valuetext', `${value} percent`);
  els.batteryOut.textContent = `${value}%`;
  els.batteryOut.dataset.level = value <= 15 ? 'low' : value <= 30 ? 'warn' : 'ok';

  const kwh = v ? energyOnboardKwh(v.batteryKwh, value) : null;
  els.batterySub.textContent = kwh !== null ? `≈ ${kwh} kWh of ${v.batteryKwh} kWh` : '';

  els.batteryConfirmBtn.textContent = `Confirm ${value}%`;
  els.batteryConfirmBtn.hidden = confirmed;
  els.batteryConfirmed.hidden = !confirmed;
  els.batteryConfirmedText.textContent = `${value}% confirmed`;

  if (state.departure.linked) state.departure.value = value;
  renderDeparture();
  els.glanceVehicle.textContent = v ? v.name : 'No vehicle selected';
  els.glanceBattery.textContent = `${value}%${confirmed ? '' : ' · confirm'}`;
}

function renderDeparture() {
  const { value, linked } = state.departure;
  els.departureBattery.value = value;
  setFill(els.departureBattery);
  els.departureBatteryOut.textContent = `${value}%`;
  els.departureReset.hidden = linked || value === state.battery.value;
  els.departureHint.textContent = linked
    ? 'Matches your current battery. Change it if you’ll charge before leaving.'
    : `Different from your current ${state.battery.value}%.`;
  renderRangeCheck();
}

function renderRangeCheck() {
  const v = getVehicle();
  const reserve = Number(els.minArrivalBattery.value);
  const depart = state.departure.value;
  if (!v) { els.rangeCheck.innerHTML = ''; return; }
  if (!v.rangeKm) {
    els.rangeCheck.innerHTML = '<strong>Range check unavailable</strong><span>This vehicle has no saved range, so EVora can’t estimate how far it can go.</span>';
    return;
  }
  if (depart <= reserve) {
    els.rangeCheck.innerHTML = `<strong>Charging will be needed</strong><span>You’d leave at ${depart}% and want ${reserve}% left on arrival, so the battery has no spare range to drive on.</span>`;
    return;
  }
  const est = estimateDrivableRange({ rangeKm: v.rangeKm, batteryPercent: depart, reservePercent: reserve });
  els.rangeCheck.innerHTML = `<strong>About ${fmtKm(est.toReserveKm)} without charging</strong><span>From ${depart}% down to your ${reserve}% minimum. Assumes ${Math.round(REAL_WORLD_RANGE_FACTOR * 100)}% of the rated ${fmtKm(v.rangeKm)} range in real-world driving.</span>`;
}

function renderStrategyHelp() {
  els.strategyHelp.textContent = STRATEGY_HELP[strategy()];
}

// ============================================================
// Route inputs, location search
// ============================================================
function sideEls(side) {
  return side === 'origin'
    ? { input: els.origin, list: els.originList, status: els.originStatus, error: els.originError }
    : { input: els.destination, list: els.destList, status: els.destStatus, error: els.destError };
}

function renderLocationMode() {
  const geocoding = getCapabilities().geocoding;
  els.locationHint.hidden = geocoding;
  if (!geocoding) {
    els.locationHint.textContent = 'Location search isn’t connected yet, so places are used exactly as you type them and aren’t verified.';
  }
  ['origin', 'destination'].forEach(renderLocationStatus);
}

function renderLocationStatus(side) {
  const { input, status } = sideEls(side);
  if (!getCapabilities().geocoding || !input.value.trim()) { status.hidden = true; return; }
  const verified = !!state[side].place;
  status.hidden = false;
  status.className = `loc-status ${verified ? 'is-verified' : 'is-typed'}`;
  status.textContent = verified ? 'Verified location' : 'Typed only. Choose a suggestion to verify it.';
}

function setPlace(side, place) {
  state[side].place = place;
  renderLocationStatus(side);
}

function setupAutocomplete(side) {
  if (!getCapabilities().geocoding) return;
  const { input, list } = sideEls(side);
  let timer = null;
  let controller = null;
  let items = [];
  let active = -1;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const highlight = (i) => {
    active = i;
    list.querySelectorAll('[role="option"]').forEach((li, idx) => li.setAttribute('aria-selected', String(idx === i)));
    if (i >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${i}`);
    else input.removeAttribute('aria-activedescendant');
  };
  const choose = (i) => {
    const place = items[i];
    if (!place) return;
    input.value = place.label;
    setPlace(side, place);
    updateField(side);
    close();
    markStale();
  };

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', list.id);

  input.addEventListener('input', () => {
    setPlace(side, null);
    clearTimeout(timer);
    controller?.abort();
    if (input.value.trim().length < 3) { close(); return; }
    timer = setTimeout(async () => {
      controller = new AbortController();
      items = await searchPlaces(input.value, { signal: controller.signal });
      if (document.activeElement !== input) return;
      if (!items.length) { close(); return; }
      list.innerHTML = items
        .map((p, i) => `<li role="option" id="${list.id}-${i}" aria-selected="false" data-i="${i}">${esc(p.label)}</li>`)
        .join('');
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      highlight(-1);
    }, 250);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight((active + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight((active - 1 + items.length) % items.length); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { close(); }
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[role="option"]');
    if (li) { e.preventDefault(); choose(Number(li.dataset.i)); }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
}

function swapLocations() {
  const a = els.origin.value;
  els.origin.value = els.destination.value;
  els.destination.value = a;
  [state.origin.place, state.destination.place] = [state.destination.place, state.origin.place];
  els.swapLocations.classList.add('is-swapping');
  setTimeout(() => els.swapLocations.classList.remove('is-swapping'), 350);
  renderLocationMode();
  updateField('origin');
  updateField('destination');
  markStale();
}

// ============================================================
// Validation
// ============================================================
const FIELDS = {
  vehicle: { control: () => els.vehicleSelect, error: () => els.vehicleError, label: 'Vehicle' },
  battery: { control: () => els.currentBattery, error: () => els.batteryError, label: 'Battery level' },
  origin: { control: () => els.origin, error: () => els.originError, label: 'Starting location' },
  destination: { control: () => els.destination, error: () => els.destError, label: 'Destination' },
};

/** Returns an error message for the field, or '' when it is valid. */
function fieldProblem(name) {
  switch (name) {
    case 'vehicle':
      return getVehicle() ? '' : 'Choose one of your saved vehicles.';
    case 'battery':
      return state.battery.confirmed ? '' : 'Confirm your current battery level before planning.';
    case 'origin':
      return locText('origin') ? '' : 'Enter a starting location.';
    case 'destination': {
      const dest = locText('destination');
      if (!dest) return 'Enter a destination.';
      if (dest.toLowerCase() === locText('origin').toLowerCase()) return 'The destination is the same as the starting location.';
      return '';
    }
    default: return '';
  }
}

function paintField(name, message) {
  const f = FIELDS[name];
  const control = f.control();
  const error = f.error();
  error.textContent = message;
  error.hidden = !message;
  control.classList.toggle('is-invalid', !!message);
  if (message) control.setAttribute('aria-invalid', 'true');
  else control.removeAttribute('aria-invalid');
}

/** Re-checks one field. Errors only appear after the first submit attempt;
 *  once visible they clear the moment the field becomes valid. */
function updateField(name) {
  if (!state.submitAttempted) return;
  paintField(name, fieldProblem(name));
  if (name === 'origin') paintField('destination', fieldProblem('destination'));
  refreshSummary();
}

function refreshSummary() {
  const invalid = Object.keys(FIELDS).filter((n) => fieldProblem(n));
  if (!state.submitAttempted || !invalid.length) { els.formSummary.hidden = true; return invalid; }
  els.formSummary.textContent = `Fix ${invalid.length === 1 ? 'this field' : `these ${invalid.length} fields`} to continue: ${invalid.map((n) => FIELDS[n].label).join(', ')}.`;
  els.formSummary.hidden = false;
  return invalid;
}

function validateAll() {
  Object.keys(FIELDS).forEach((n) => paintField(n, fieldProblem(n)));
  const invalid = refreshSummary();
  if (invalid.length) {
    const first = FIELDS[invalid[0]].control();
    first.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
    first.focus({ preventScroll: true });
  }
  return invalid.length === 0;
}

// ============================================================
// Planning
// ============================================================
function buildRequest() {
  const v = getVehicle();
  const place = (side) => {
    const p = state[side].place;
    const text = locText(side);
    return p && p.label === text
      ? { text, verified: true, lat: p.lat, lng: p.lng, place_id: p.id }
      : { text, verified: false };
  };
  const request = {
    vehicle: {
      id: v.id, name: v.name, battery_kwh: v.batteryKwh, range_km: v.rangeKm,
      connector: v.connector, max_dc_kw: v.maxDcKw, max_ac_kw: v.maxAcKw,
    },
    battery: {
      current_percent: state.battery.value,
      departure_percent: state.departure.value,
      min_arrival_percent: Number(els.minArrivalBattery.value),
    },
    origin: place('origin'),
    destination: place('destination'),
    journey_type: journeyType(),
    preferences: {
      strategy: strategy(),
      avoid_tolls: $('avoidTolls').checked,
      prefer_highways: $('preferHighways').checked,
      prefer_reliable_stations: $('preferReliable').checked,
    },
    assumptions: { real_world_range_factor: REAL_WORLD_RANGE_FACTOR },
  };
  return request;
}

function setPlanning(on) {
  state.planning = on;
  els.planJourneyBtn.disabled = on;
  els.planJourneyBtn.classList.toggle('is-loading', on);
  els.planJourneyBtn.setAttribute('aria-busy', String(on));
  els.planJourneyLabel.textContent = on ? 'Planning your journey…' : 'Plan journey';
}

const PLAN_ERRORS = {
  NO_ROUTE: 'No drivable route was found between these locations. Check the spelling, or try a nearby town or landmark.',
  GEOCODE_FAILED: 'We couldn’t find one of these locations. Add a city or state, or pick a suggestion from the list.',
  UNSUPPORTED_REGION: 'Route planning isn’t available for this region yet.',
  RATE_LIMITED: 'Too many requests in a short time. Wait a moment, then try again.',
  NETWORK: 'We couldn’t reach the planning service. Check your connection, then try again.',
  NOT_DEPLOYED: 'The route planning service isn’t reachable. This is a setup problem rather than an issue with your inputs.',
  BAD_RESPONSE: 'The planning service sent back something we couldn’t read. Try again; if it keeps happening, contact support.',
  UNKNOWN: 'Something went wrong while planning your journey. Try again.',
};

function showPlanError(code) {
  if (code === 'AUTH') {
    els.planError.innerHTML = 'Your session has expired. <a href="signin.html">Sign in again</a> to plan a journey.';
  } else {
    els.planError.textContent = PLAN_ERRORS[code] || PLAN_ERRORS.UNKNOWN;
  }
  els.planError.hidden = false;
  els.planError.focus({ preventScroll: true });
}

async function onSubmit(e) {
  e.preventDefault();
  if (state.planning) return;
  state.submitAttempted = true;
  els.planError.hidden = true;
  if (!validateAll()) return;

  setPlanning(true);
  const request = buildRequest();
  let outcome;
  try {
    outcome = await planJourney(request);
  } catch (err) {
    console.error('[journey-planner] planJourney threw', err);
    outcome = { ok: false, code: 'UNKNOWN' };
  }
  setPlanning(false);

  if (outcome.ok) {
    state.request = request;
    state.result = outcome.result;
    state.selectedRouteId = outcome.result.recommendedRouteId;
    state.stopChoices = {};
    renderOutcome();
  } else if (outcome.code === 'NOT_CONFIGURED') {
    state.request = request;
    state.result = null;
    renderOutcome();
  } else {
    console.warn('[journey-planner] planning failed:', outcome.code, outcome.message || '');
    showPlanError(outcome.code);
  }
}

function markStale() {
  if (!state.resultsShown) return;
  els.staleNotice.hidden = false;
}

// ============================================================
// Results
// ============================================================
const selectedRoute = () => state.result?.routes.find((r) => r.id === state.selectedRouteId) || null;

function renderOutcome() {
  els.staleNotice.hidden = true;
  els.resultsSub.textContent = `${state.request.origin.text} to ${state.request.destination.text}`;
  if (state.result) renderPlanned(); else renderUnavailable();
  els.plannerResults.hidden = false;
  state.resultsShown = true;
  pushToMap();
  els.plannerResults.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  els.plannerResults.focus({ preventScroll: true });
}

function unavailableRow(title, reason) {
  return `<div class="unavail-row"><span class="unavail-title">${esc(title)}</span><span class="unavail-reason">${esc(reason)}</span></div>`;
}

function summaryCard(request) {
  const v = getVehicle();
  const loc = (l) => `${esc(l.text)}${getCapabilities().geocoding ? ` <span class="tag ${l.verified ? 'tag--ok' : ''}">${l.verified ? 'Verified' : 'Typed'}</span>` : ''}`;
  const prefs = [
    request.preferences.avoid_tolls && 'Avoid tolls',
    request.preferences.prefer_highways && 'Prefer highways',
    request.preferences.prefer_reliable_stations && 'Reliable stations',
  ].filter(Boolean);
  const rows = [
    ['Vehicle', v ? esc(v.name) : '—'],
    ['Battery', `${request.battery.current_percent}% now · leaving at ${request.battery.departure_percent}% · arrive with at least ${request.battery.min_arrival_percent}%`],
    ['From', loc(request.origin)],
    ['To', loc(request.destination)],
    ['Journey type', TYPE_LABEL[request.journey_type]],
    ['Charging strategy', { fastest: 'Fastest', balanced: 'Balanced', min_stops: 'Minimum Stops' }[request.preferences.strategy]],
    ['Preferences', prefs.length ? prefs.join(', ') : 'None selected'],
  ];
  return `<div class="planner-card"><span class="planner-card-label">Your inputs</span><dl class="summary-list">${rows
    .map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('')}</dl></div>`;
}

function renderUnavailable() {
  const req = state.request;
  const full = req.journey_type === 'full';
  els.resultsBody.innerHTML = `
    <div class="result-notice">
      <span class="result-notice-icon" aria-hidden="true">${ICONS.error}</span>
      <div>
        <h3>Route calculation isn’t connected yet</h3>
        <p>Your inputs are valid, but EVora can’t calculate distance, travel time, charging stops or costs until a routing service is connected. Nothing below is estimated or sample data.</p>
        <details class="dev-note">
          <summary>What needs to be connected</summary>
          <ul>
            <li><strong>Journey planning</strong>: a function named in <code>VITE_JOURNEY_PLAN_FUNCTION</code> that returns routes, charging stops and costs (contract in <code>src/js/journey-config.js</code>).</li>
            <li><strong>Charging stations</strong>: connector, power, availability and tariff data, used by that function.</li>
            <li><strong>Places along the route</strong>: restaurants, cafes and rest stops for Full Journey.</li>
            <li><strong>Location search</strong>: <code>VITE_GEOCODE_FUNCTION</code> for verified places and suggestions.</li>
            <li><strong>Map</strong>: a map adapter registered with <code>registerMapAdapter()</code>.</li>
          </ul>
        </details>
      </div>
    </div>
    <div class="results-stats">
      ${['Distance', 'Estimated travel time', 'Charging stops', 'Arrival battery']
        .map((l) => `<div class="results-stat is-empty"><span class="results-stat-value">—</span><span class="results-stat-label">${l}</span></div>`).join('')}
    </div>
    <div class="planner-card unavail-card">
      ${unavailableRowsHtml(full)}
    </div>
    ${summaryCard(req)}`;
}

function unavailableRowsHtml(full) {
  return [
    unavailableRow('Recommended charging stops', 'Needs a calculated route and charging-station data.'),
    unavailableRow('Alternative routes', 'Needs a routing service.'),
    unavailableRow('Estimated journey cost', 'Needs a route and station tariffs.'),
    full ? unavailableRow('Restaurants, cafes and rest stops', 'Needs a calculated route and places data.') : '',
  ].join('');
}

// ---- planned (real provider result) ----
function stopCard(stop, index, route) {
  const v = getVehicle();
  const meta = [];
  if (stop.connector) meta.push(esc(stop.connector));
  if (stop.powerKw !== null) meta.push(`${stop.powerKw} kW`);
  const compat = stop.compatible
    ? `<span class="badge badge--ok">Compatible${v?.connector ? ` with ${esc(v.connector)}` : ''}</span>`
    : '<span class="badge badge--warn">Connector may not match your vehicle</span>';
  const rel = stop.reliability ? `<span class="badge badge--${stop.reliability === 'high' ? 'ok' : stop.reliability === 'medium' ? 'mid' : 'warn'}">${stop.reliability[0].toUpperCase()}${stop.reliability.slice(1)} reliability</span>` : '';
  const maps = stop.lat !== null && stop.lng !== null
    ? `<a class="stop-link" href="https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}" target="_blank" rel="noopener">Open in Maps</a>` : '';
  const change = stop.alternatives.length
    ? `<label class="stop-change"><span>Change stop</span><select data-stop-index="${index}">
         <option value="">${esc(stop.name)} (current)</option>
         ${stop.alternatives.map((a) => `<option value="${esc(a.stationId)}">${esc(a.name)}${a.powerKw ? ` · ${a.powerKw} kW` : ''}</option>`).join('')}
       </select></label>` : '';
  return `
    <article class="charge-stop-card">
      <span class="charge-stop-tag">Stop ${index + 1}${stop.distanceFromStartKm !== null ? ` · ${fmtKm(stop.distanceFromStartKm)} in` : ''}</span>
      <h4 class="charge-stop-name">${esc(stop.name)}</h4>
      ${stop.address ? `<div class="charge-stop-loc">${esc(stop.address)}</div>` : ''}
      <div class="charge-stop-batteries">
        <div class="charge-stop-batt"><span class="charge-stop-batt-value">${fmtPct(stop.arrivalPercent)}</span><span class="charge-stop-batt-label">Arrive</span></div>
        <span class="charge-stop-arrow">${ARROW}</span>
        <div class="charge-stop-batt"><span class="charge-stop-batt-value">${fmtPct(stop.departurePercent)}</span><span class="charge-stop-batt-label">Leave</span></div>
      </div>
      <div class="charge-stop-meta">
        ${meta.length ? `<span>${meta.join(' · ')}</span>` : ''}
        <span>Charging time <b>${stop.chargeMinutes !== null ? fmtDuration(stop.chargeMinutes) : 'Unavailable'}</b></span>
        <span>Cost <b>${stop.costInr !== null ? fmtInr(stop.costInr) : 'Unavailable'}</b></span>
      </div>
      <div class="badge-row">${compat}${rel}</div>
      <div class="charge-stop-actions">${maps}${change}</div>
    </article>`;
}

function timelineHtml(route) {
  const nodes = [`<div class="bt-node bt-node--start"><span class="bt-node-badge">Start</span><div class="bt-node-ring">${fmtPct(state.request.battery.departure_percent)}</div></div>`];
  let prevKm = 0;
  route.chargingStops.forEach((s, i) => {
    const km = s.distanceFromStartKm;
    nodes.push(`<div class="bt-segment"><span class="bt-segment-line"></span>${km !== null ? `<span class="bt-segment-km">${fmtKm(km - prevKm)}</span>` : ''}</div>`);
    nodes.push(`<div class="bt-node bt-node--charge"><span class="bt-node-badge">Stop ${i + 1}</span><div class="bt-node-ring">${fmtPct(s.arrivalPercent)}<span class="bt-node-arrow">→</span>${fmtPct(s.departurePercent)}</div></div>`);
    if (km !== null) prevKm = km;
  });
  const last = route.chargingStops.length && prevKm ? route.distanceKm - prevKm : route.distanceKm;
  nodes.push(`<div class="bt-segment"><span class="bt-segment-line"></span><span class="bt-segment-km">${fmtKm(last)}</span></div>`);
  nodes.push(`<div class="bt-node bt-node--dest"><span class="bt-node-badge">Arrive</span><div class="bt-node-ring">${fmtPct(route.arrivalPercent)}</div></div>`);
  return nodes.join('');
}

function reachabilityNote(route) {
  const v = getVehicle();
  const reserve = state.request.battery.min_arrival_percent;
  const est = v ? estimateDrivableRange({ rangeKm: v.rangeKm, batteryPercent: state.request.battery.departure_percent, reservePercent: reserve }) : null;
  const a = assessReachability(route.distanceKm, est);
  const needs = route.needsCharging ?? (a.known ? a.needsCharging : null);
  if (needs === null) return '';
  const range = est ? ` At ${state.request.battery.departure_percent}% your estimated range is about ${fmtKm(est.toReserveKm)} before reaching ${reserve}%.` : '';
  return needs
    ? `<div class="reach-note reach-note--charge"><strong>Charging is needed.</strong> This route is ${fmtKm(route.distanceKm)}.${range}</div>`
    : `<div class="reach-note reach-note--ok"><strong>No charging needed.</strong> You can reach the destination within your ${reserve}% minimum.${range}</div>`;
}

function costHtml(route) {
  const c = route.cost;
  const lines = c ? [['Energy', c.energy], ['Charging', c.charging], ['Tolls', c.tolls]].filter(([, n]) => n !== null) : [];
  if (!c || (!lines.length && c.total === null)) return unavailableRow('Estimated journey cost', 'No reliable pricing data was returned for this route.');
  return `<div class="cost-card">
    ${lines.map(([k, n]) => `<div class="cost-row"><span>${k}</span><span>${fmtInr(n)}</span></div>`).join('')}
    ${c.total !== null ? `<div class="cost-row is-total"><span>Estimated total</span><span>${fmtInr(c.total)}</span></div>` : ''}
    <p class="cost-note">Estimates only. Actual prices depend on each operator’s tariff at the time.</p>
  </div>`;
}

function optionalStopsHtml(route) {
  const { places } = state.result.dataSources;
  if (!places) return unavailableRow('Restaurants, cafes and rest stops', 'Places data along the route isn’t connected yet.');
  if (!route.optionalStops.length) return unavailableRow('Restaurants, cafes and rest stops', 'None were found along this route.');
  return `<div class="poi-grid">${route.optionalStops.map((p) => `
    <div class="poi-card">
      <span class="poi-cat">${POI_LABEL[p.category]}</span>
      <span class="poi-name">${esc(p.name)}</span>
      <span class="poi-meta">${[
        p.distanceFromRouteM !== null ? `${p.distanceFromRouteM < 1000 ? `${Math.round(p.distanceFromRouteM)} m` : `${(p.distanceFromRouteM / 1000).toFixed(1)} km`} off route` : '',
        p.nearStopIndex !== null ? `near stop ${p.nearStopIndex + 1}` : '',
      ].filter(Boolean).join(' · ')}</span>
    </div>`).join('')}</div>`;
}

function renderPlanned() {
  const route = selectedRoute();
  const { dataSources, routes } = state.result;
  const req = state.request;
  const stopsCount = route.chargingStops.length;

  let stopsBlock;
  if (stopsCount) stopsBlock = `<div class="charging-stops-grid">${route.chargingStops.map((s, i) => stopCard(s, i, route)).join('')}</div>`;
  else if (route.needsCharging && !dataSources.stations) stopsBlock = unavailableRow('Recommended charging stops', 'Charging-station data isn’t connected yet, so stops can’t be recommended.');
  else stopsBlock = unavailableRow('Recommended charging stops', route.needsCharging ? 'No compatible stops were found for this route.' : 'None needed for this route.');

  const routeLabel = (r, i) => ROUTE_KIND_LABEL[r.kind] || `Route ${i + 1}`;
  const arrivalLow = route.arrivalPercent !== null && route.arrivalPercent < req.battery.min_arrival_percent;
  const summary = [
    `${req.origin.text} to ${req.destination.text}`, fmtKm(route.distanceKm), fmtDuration(route.durationMin),
    `${stopsCount} charging stop${stopsCount === 1 ? '' : 's'}`,
    route.arrivalPercent !== null ? `arrive with ${fmtPct(route.arrivalPercent)}` : '',
  ].filter(Boolean).join(' · ');

  els.resultsBody.innerHTML = `
    <div class="results-stats">
      <div class="results-stat"><span class="results-stat-value">${fmtKm(route.distanceKm)}</span><span class="results-stat-label">Distance</span></div>
      <div class="results-stat"><span class="results-stat-value">${fmtDuration(route.durationMin)}</span><span class="results-stat-label">Estimated travel time</span></div>
      <div class="results-stat"><span class="results-stat-value">${stopsCount}</span><span class="results-stat-label">Charging stops</span></div>
      <div class="results-stat${arrivalLow ? ' is-warn' : ''}"><span class="results-stat-value">${fmtPct(route.arrivalPercent)}</span><span class="results-stat-label">Estimated arrival battery</span></div>
    </div>
    ${arrivalLow ? `<div class="planner-alert planner-alert--warn">This route arrives below your ${req.battery.min_arrival_percent}% minimum. Try a different route or strategy.</div>` : ''}
    ${reachabilityNote(route)}

    ${stopsCount ? `<div class="planner-card battery-timeline-card"><span class="planner-card-label">Battery along the route</span><div class="battery-timeline">${timelineHtml(route)}</div></div>` : ''}

    <div class="results-block"><span class="planner-card-label">Recommended charging stops</span>${stopsBlock}</div>

    ${req.journey_type === 'full' ? `<div class="results-block"><span class="planner-card-label">Optional stops along the way</span>${optionalStopsHtml(route)}</div>` : ''}

    <div class="results-block">
      <span class="planner-card-label">Alternative routes</span>
      <div class="alt-routes-grid">${routes.map((r, i) => `
        <div class="alt-route-card ${r.id === route.id ? 'is-selected' : ''}">
          <div class="alt-route-title">${esc(routeLabel(r, i))}</div>
          <div class="alt-route-dist">${fmtKm(r.distanceKm)}</div>
          <div class="alt-route-meta">${fmtDuration(r.durationMin)} · ${r.chargingStops.length} stop${r.chargingStops.length === 1 ? '' : 's'}${r.cost?.total != null ? ` · ${fmtInr(r.cost.total)}` : ''}</div>
          <button type="button" data-route-id="${esc(r.id)}" aria-pressed="${r.id === route.id}">${r.id === route.id ? 'Selected' : 'Select route'}</button>
        </div>`).join('')}</div>
    </div>

    <div class="results-block"><span class="planner-card-label">Estimated journey cost</span>${costHtml(route)}</div>

    <div class="planner-card summary-card">
      <span class="planner-card-label">Journey summary</span>
      <p class="summary-line">${esc(summary)}</p>
      <div class="results-actions">
        <a class="btn-standard btn-inline" id="openMapsBtn" href="${esc(mapsUrl(route))}" target="_blank" rel="noopener"><span class="btn-label">Open in Google Maps</span></a>
        <button type="button" class="btn-ghost btn-inline" id="copySummaryBtn" data-summary="${esc(summary)}">Copy summary</button>
        <button type="button" class="btn-ghost btn-inline" id="replanBtn">Edit and plan again</button>
      </div>
      <p class="field-hint" id="actionStatus" role="status"></p>
    </div>`;
}

function mapsUrl(route) {
  const req = state.request;
  const point = (l) => (l.lat !== undefined ? `${l.lat},${l.lng}` : l.text);
  const params = new URLSearchParams({ api: '1', origin: point(req.origin), destination: point(req.destination), travelmode: 'driving' });
  const stops = route.chargingStops.filter((s) => s.lat !== null && s.lng !== null).map((s) => `${s.lat},${s.lng}`);
  if (stops.length) params.set('waypoints', stops.join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

async function recalculate(stopIndex, stationId) {
  const choices = { ...state.stopChoices };
  if (stationId) choices[stopIndex] = stationId; else delete choices[stopIndex];
  const request = {
    ...state.request,
    selected_stops: Object.entries(choices).map(([i, id]) => ({ stop_index: Number(i), station_id: id })),
  };
  els.resultsBody.setAttribute('aria-busy', 'true');
  els.resultsBody.classList.add('is-recalculating');
  const outcome = await planJourney(request);
  els.resultsBody.classList.remove('is-recalculating');
  els.resultsBody.removeAttribute('aria-busy');
  if (!outcome.ok) { renderPlanned(); showPlanError(outcome.code); return; }
  state.stopChoices = choices;
  state.result = outcome.result;
  if (!outcome.result.routes.some((r) => r.id === state.selectedRouteId)) state.selectedRouteId = outcome.result.recommendedRouteId;
  renderPlanned();
  pushToMap();
}

function onResultsClick(e) {
  const routeBtn = e.target.closest('[data-route-id]');
  if (routeBtn) {
    state.selectedRouteId = routeBtn.dataset.routeId;
    renderPlanned();
    pushToMap();
    return;
  }
  if (e.target.closest('#replanBtn')) {
    els.origin.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
    els.origin.focus({ preventScroll: true });
    return;
  }
  const copy = e.target.closest('#copySummaryBtn');
  if (copy) {
    const status = $('actionStatus');
    navigator.clipboard?.writeText(copy.dataset.summary).then(
      () => { status.textContent = 'Summary copied.'; },
      () => { status.textContent = 'Couldn’t copy automatically. Select the summary text and copy it manually.'; },
    ) ?? (status.textContent = 'Copying isn’t supported in this browser. Select the summary text and copy it manually.');
  }
}
function onResultsChange(e) {
  const sel = e.target.closest('select[data-stop-index]');
  if (sel) recalculate(Number(sel.dataset.stopIndex), sel.value);
}

// ============================================================
// Map integration point
// ============================================================
function setupMap() {
  state.map = mountMap(els.mapCanvas);
  els.mapCanvas.hidden = !state.map;
  els.mapPlaceholder.hidden = !!state.map;
}
function pushToMap() {
  if (!state.map) return;
  try {
    const route = selectedRoute();
    state.map.render({
      origin: state.request.origin,
      destination: state.request.destination,
      route,
      chargingStops: route?.chargingStops || [],
      optionalStops: route?.optionalStops || [],
    });
  } catch (err) {
    console.error('[journey-planner] map render failed', err);
  }
}

// ============================================================
// Wiring
// ============================================================
function wireEvents() {
  els.form.addEventListener('submit', onSubmit);

  els.vehicleSelect.addEventListener('change', () => selectVehicle(els.vehicleSelect.value, { user: true }));

  const commitBattery = () => {
    state.battery.confirmed = true;
    renderBattery();
    updateField('battery');
  };
  els.currentBattery.addEventListener('input', () => {
    state.battery.value = Number(els.currentBattery.value);
    commitBattery();
  });
  els.batteryConfirmBtn.addEventListener('click', commitBattery);

  els.departureBattery.addEventListener('input', () => {
    state.departure.value = Number(els.departureBattery.value);
    state.departure.linked = false;
    renderDeparture();
  });
  els.departureReset.addEventListener('click', () => {
    state.departure.linked = true;
    state.departure.value = state.battery.value;
    renderDeparture();
    markStale();
  });
  els.minArrivalBattery.addEventListener('input', () => {
    setFill(els.minArrivalBattery);
    els.minArrivalBatteryOut.textContent = `${els.minArrivalBattery.value}%`;
    renderRangeCheck();
  });

  document.querySelectorAll('input[name="chargingStrategy"]').forEach((r) => r.addEventListener('change', renderStrategyHelp));

  els.origin.addEventListener('input', () => { updateField('origin'); renderLocationStatus('origin'); });
  els.destination.addEventListener('input', () => { updateField('destination'); renderLocationStatus('destination'); });
  els.swapLocations.addEventListener('click', swapLocations);
  setupAutocomplete('origin');
  setupAutocomplete('destination');

  els.prefsToggle.addEventListener('click', () => {
    const expanded = els.prefsToggle.getAttribute('aria-expanded') === 'true';
    els.prefsToggle.setAttribute('aria-expanded', String(!expanded));
    els.prefsBody.classList.toggle('is-collapsed', expanded);
  });

  // Any input change after a plan is on screen makes that plan out of date.
  const staleFromInputs = (e) => { if (!e.target.closest('#plannerResults')) markStale(); };
  els.form.addEventListener('input', staleFromInputs);
  els.form.addEventListener('change', staleFromInputs);

  els.resultsBody.addEventListener('click', onResultsClick);
  els.resultsBody.addEventListener('change', onResultsChange);
}

async function init() {
  cacheEls();
  let user = null;
  try {
    user = await initDashShell();
  } catch (err) {
    console.error('[journey-planner] auth check failed', err);
    showStatus('auth');
    return;
  }
  if (!user) { showStatus('auth'); return; }
  state.user = user;

  els.minArrivalBattery.value = MIN_ARRIVAL_DEFAULT;
  els.minArrivalBatteryOut.textContent = `${MIN_ARRIVAL_DEFAULT}%`;
  setFill(els.minArrivalBattery);
  els.currentBattery.value = state.battery.value;

  wireEvents();
  setupMap();
  await loadVehicles();
}

init();
