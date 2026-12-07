import { supabase } from './supabase.js';

// ============================================================
// EVora — Journey Planner: configuration + integration points
//
// Nothing in this file calculates a route, finds a station or draws a
// map. It is the one place where real providers plug in. Each capability
// is OFF until configured, and while it is off the planner says so —
// it never substitutes sample data.
//
// Providers are reached through Supabase Edge Functions so API keys stay
// server-side. Set these in .env (see .env.example):
//
//   VITE_GEOCODE_FUNCTION        name of the geocoding/autocomplete function
//   VITE_JOURNEY_PLAN_FUNCTION   name of the journey-planning function
//   VITE_JOURNEY_DEFAULT_BATTERY initial battery slider value (default 80)
//
// The request/response contracts are documented next to each function.
// ============================================================

const env = import.meta.env || {};

function clampPercent(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : fallback;
}

export const JOURNEY_CONFIG = Object.freeze({
  /** Initial value of the current-battery slider. The user must still confirm it. */
  defaultBatteryPercent: clampPercent(env.VITE_JOURNEY_DEFAULT_BATTERY, 80),
  defaultMinArrivalPercent: 15,
  geocodeFunction: (env.VITE_GEOCODE_FUNCTION || '').trim(),
  planFunction: (env.VITE_JOURNEY_PLAN_FUNCTION || '').trim(),
});

/** What is actually connected right now. */
export function getCapabilities() {
  return {
    geocoding: !!JOURNEY_CONFIG.geocodeFunction,
    routing: !!JOURNEY_CONFIG.planFunction,
    map: typeof mapFactory === 'function',
  };
}

// ------------------------------------------------------------
// Geocoding / autocomplete
//
// Request  (function body):  { query: string, limit: number }
// Response (JSON):           { results: [{ id, label, lat, lng }] }
//
// Returns [] when geocoding isn't configured or the lookup fails — the
// caller treats that as "no suggestions", never as a verified place.
// ------------------------------------------------------------
export async function searchPlaces(query, { signal } = {}) {
  if (!JOURNEY_CONFIG.geocodeFunction) return [];
  const q = String(query || '').trim();
  if (q.length < 3) return [];
  try {
    const { data, error } = await supabase.functions.invoke(JOURNEY_CONFIG.geocodeFunction, {
      body: { query: q, limit: 5 },
      signal,
    });
    if (error || !data || !Array.isArray(data.results)) return [];
    return data.results
      .filter((r) => r && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)) && r.label)
      .map((r) => ({ id: String(r.id ?? `${r.lat},${r.lng}`), label: String(r.label), lat: Number(r.lat), lng: Number(r.lng) }));
  } catch {
    return [];
  }
}

// ------------------------------------------------------------
// Journey planning
//
// Request (function body):
//   {
//     vehicle:     { id, name, battery_kwh, range_km, connector, max_dc_kw, max_ac_kw },
//     battery:     { current_percent, departure_percent, min_arrival_percent },
//     origin:      { text, verified, lat?, lng?, place_id? },
//     destination: { text, verified, lat?, lng?, place_id? },
//     journey_type: 'direct' | 'full',
//     preferences: { strategy: 'fastest'|'balanced'|'min_stops',
//                    avoid_tolls, prefer_highways, prefer_reliable_stations },
//     assumptions: { real_world_range_factor },
//     selected_stops?: [{ stop_index, station_id }]   // set when recalculating
//   }
//
// Response (JSON) on success:
//   {
//     status: 'ok',
//     data_sources: { routing: true, stations: boolean, places: boolean },
//     recommended_route_id: string,
//     routes: [{
//       id, kind: 'fastest' | 'fewest_stops' | 'lowest_cost',
//       distance_km, duration_min, arrival_percent,
//       needs_charging: boolean,
//       charging_stops: [{
//         station_id, name, address?, lat, lng,
//         distance_from_start_km?, connector, power_kw,
//         arrival_percent, departure_percent, charge_minutes,
//         cost_inr: number | null,          // null when no reliable tariff
//         reliability: 'high'|'medium'|'low' | null,
//         compatible: boolean,
//         alternatives?: [{ station_id, name, ... same fields }]
//       }],
//       cost: { energy_inr, charging_inr, tolls_inr, total_inr } | null,
//       polyline?: string | [[lat,lng]],
//       optional_stops?: [{ id, name, category: 'restaurant'|'cafe'|'rest_stop',
//                           lat, lng, distance_from_route_m, near_stop_index?: number }]
//     }]
//   }
// Response on failure: { status: 'error', code, message }
//   codes: NO_ROUTE | GEOCODE_FAILED | UNSUPPORTED_REGION | RATE_LIMITED
//
// planJourney() resolves to:
//   { ok: true,  result }
//   { ok: false, code, message? }
// where code is one of the response codes above or:
//   NOT_CONFIGURED | NOT_DEPLOYED | AUTH | NETWORK | BAD_RESPONSE | UNKNOWN
// ------------------------------------------------------------
export async function planJourney(request) {
  if (!JOURNEY_CONFIG.planFunction) return { ok: false, code: 'NOT_CONFIGURED' };

  let data;
  let error;
  try {
    ({ data, error } = await supabase.functions.invoke(JOURNEY_CONFIG.planFunction, { body: request }));
  } catch (e) {
    return { ok: false, code: 'NETWORK', message: e?.message };
  }

  if (error) {
    const status = error.context?.status;
    if (status === 404) return { ok: false, code: 'NOT_DEPLOYED' };
    if (status === 401 || status === 403) return { ok: false, code: 'AUTH' };
    if (status === 429) return { ok: false, code: 'RATE_LIMITED' };
    // The function may have answered with a structured error body.
    try {
      const body = await error.context?.json?.();
      if (body?.code) return { ok: false, code: String(body.code), message: body.message };
    } catch { /* fall through */ }
    if (error.name === 'FunctionsFetchError') return { ok: false, code: 'NETWORK' };
    return { ok: false, code: 'UNKNOWN', message: error.message };
  }

  if (data?.status === 'error') return { ok: false, code: String(data.code || 'UNKNOWN'), message: data.message };

  const result = sanitizeResult(data);
  return result ? { ok: true, result } : { ok: false, code: 'BAD_RESPONSE' };
}

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

function sanitizeStop(s, i) {
  return {
    stationId: String(s.station_id ?? `stop-${i}`),
    name: String(s.name || 'Charging station'),
    address: s.address ? String(s.address) : '',
    lat: num(s.lat), lng: num(s.lng),
    distanceFromStartKm: num(s.distance_from_start_km),
    connector: s.connector ? String(s.connector) : '',
    powerKw: num(s.power_kw),
    arrivalPercent: num(s.arrival_percent),
    departurePercent: num(s.departure_percent),
    chargeMinutes: num(s.charge_minutes),
    costInr: num(s.cost_inr),
    reliability: ['high', 'medium', 'low'].includes(s.reliability) ? s.reliability : null,
    compatible: s.compatible !== false,
    alternatives: Array.isArray(s.alternatives) ? s.alternatives.map(sanitizeStop) : [],
  };
}

/** Coerces a provider response into the shape the UI renders, or null if
 *  it has no usable route. Unknown numbers become null, never 0. */
function sanitizeResult(data) {
  if (!data || data.status !== 'ok' || !Array.isArray(data.routes) || !data.routes.length) return null;
  const routes = data.routes
    .map((r, i) => ({
      id: String(r.id ?? `route-${i}`),
      kind: ['fastest', 'fewest_stops', 'lowest_cost'].includes(r.kind) ? r.kind : null,
      distanceKm: num(r.distance_km),
      durationMin: num(r.duration_min),
      arrivalPercent: num(r.arrival_percent),
      needsCharging: typeof r.needs_charging === 'boolean' ? r.needs_charging : null,
      chargingStops: Array.isArray(r.charging_stops) ? r.charging_stops.map(sanitizeStop) : [],
      cost: r.cost && typeof r.cost === 'object'
        ? { energy: num(r.cost.energy_inr), charging: num(r.cost.charging_inr), tolls: num(r.cost.tolls_inr), total: num(r.cost.total_inr) }
        : null,
      polyline: r.polyline || null,
      optionalStops: Array.isArray(r.optional_stops)
        ? r.optional_stops.filter((p) => p && p.name).map((p, j) => ({
            id: String(p.id ?? `poi-${j}`),
            name: String(p.name),
            category: ['restaurant', 'cafe', 'rest_stop'].includes(p.category) ? p.category : 'rest_stop',
            lat: num(p.lat), lng: num(p.lng),
            distanceFromRouteM: num(p.distance_from_route_m),
            nearStopIndex: num(p.near_stop_index),
          }))
        : [],
    }))
    .filter((r) => r.distanceKm !== null && r.durationMin !== null);
  if (!routes.length) return null;

  const src = data.data_sources || {};
  return {
    dataSources: { routing: true, stations: src.stations === true, places: src.places === true },
    recommendedRouteId: routes.some((r) => r.id === data.recommended_route_id) ? data.recommended_route_id : routes[0].id,
    routes,
  };
}

// ------------------------------------------------------------
// Map
//
// No mapping SDK is bundled: a real map needs a provider account and a
// public token. To connect one, register an adapter once at start-up:
//
//   registerMapAdapter((container) => ({
//     render({ origin, destination, route, chargingStops, optionalStops }) {...},
//     clear() {...},
//     destroy() {...},
//   }));
//
// `route` is the selected route from planJourney() (polyline included),
// the stops arrays use the sanitised shapes above. Until then the page
// keeps its labelled placeholder.
// ------------------------------------------------------------
let mapFactory = null;

export function registerMapAdapter(factory) {
  mapFactory = typeof factory === 'function' ? factory : null;
}

/** Mounts the registered map into `container`, or returns null. */
export function mountMap(container) {
  if (!mapFactory || !container) return null;
  try {
    return mapFactory(container) || null;
  } catch (e) {
    console.error('[journey] map adapter failed to mount', e);
    return null;
  }
}
