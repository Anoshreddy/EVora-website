// ============================================================
// EVora — Journey Planner: vehicle helpers (pure, no DOM, no I/O)
//
// The `vehicles` table schema is not defined anywhere in this repo,
// so every field is read defensively from a list of plausible column
// names (and from a nested `specs` object, like the Add Vehicle
// catalog uses). A spec that can't be found is `null` — it is never
// guessed or defaulted, and the UI shows "Not specified" for it.
// ============================================================

/** Share of rated (certified) range assumed to be achievable in
 *  real-world driving. This is an assumption, shown to the user as such. */
export const REAL_WORLD_RANGE_FACTOR = 0.8;

function pick(row, keys) {
  for (const k of keys) {
    const v = row?.[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  const specs = row?.specs;
  if (specs && typeof specs === 'object') {
    for (const k of keys) {
      const v = specs[k];
      if (v !== undefined && v !== null && v !== '') return v;
    }
  }
  return null;
}

/** "40.5 kWh" | "465 km" | 40.5 -> number, else null. Rejects <= 0. */
export function toNumber(value) {
  if (value === null || value === undefined) return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toText(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s ? s : null;
}

/** Turns a raw `vehicles` row into the fields the planner needs.
 *  `id` is always a string so it can round-trip through <select>. */
export function normalizeVehicle(row, index = 0) {
  const brand = toText(pick(row, ['brand', 'brand_name', 'make']));
  const model = toText(pick(row, ['model', 'model_name']));
  const nickname = toText(row?.nickname);
  const variant = toText(pick(row, ['variant', 'variant_name', 'trim']));
  const year = toText(row?.year);

  const fullName = [brand, model].filter(Boolean).join(' ');
  return {
    id: String(row?.id ?? `row-${index}`),
    raw: row,
    isPrimary: row?.is_primary === true || row?.primary === true,
    name: nickname || fullName || 'My EV',
    // When a nickname hides the model, keep the model visible as a subtitle.
    subtitle: [nickname ? fullName : '', variant, year].filter(Boolean).join(' · '),
    batteryKwh: toNumber(pick(row, ['battery_kwh', 'battery_capacity_kwh', 'battery_capacity', 'usable_battery_kwh', 'battery'])),
    rangeKm: toNumber(pick(row, ['range_km', 'rated_range_km', 'claimed_range_km', 'wltp_range_km', 'arai_range_km', 'range'])),
    connector: toText(pick(row, ['connector', 'connector_type', 'charging_connector', 'dc_connector'])),
    maxDcKw: toNumber(pick(row, ['max_dc_kw', 'max_dc_charging_kw', 'dc_max_kw', 'max_charging_kw', 'maxDc'])),
    maxAcKw: toNumber(pick(row, ['max_ac_kw', 'max_ac_charging_kw', 'ac_max_kw', 'maxAc'])),
  };
}

/** Which specs the planner can't use for this vehicle (for a gentle warning). */
export function missingSpecs(vehicle) {
  const missing = [];
  if (!vehicle.rangeKm) missing.push('range');
  if (!vehicle.batteryKwh) missing.push('battery capacity');
  if (!vehicle.connector) missing.push('connector');
  return missing;
}

/**
 * Estimated distance the vehicle can cover from `batteryPercent` down to
 * `reservePercent`, using rated range x real-world factor.
 *
 * This only uses the vehicle's own specs and the user's inputs — it is
 * not a route calculation. Returns null when the rated range is unknown.
 */
export function estimateDrivableRange({ rangeKm, batteryPercent, reservePercent, factor = REAL_WORLD_RANGE_FACTOR }) {
  if (!rangeKm) return null;
  const usablePct = Math.max(0, batteryPercent - reservePercent);
  const fullRealWorldKm = rangeKm * factor;
  return {
    fullChargeKm: Math.round(fullRealWorldKm),
    toReserveKm: Math.round((fullRealWorldKm * usablePct) / 100),
    usablePct,
  };
}

/** Energy currently in the pack, from capacity x percent. null if capacity unknown. */
export function energyOnboardKwh(batteryKwh, batteryPercent) {
  if (!batteryKwh) return null;
  return Math.round(((batteryKwh * batteryPercent) / 100) * 10) / 10;
}

/**
 * Given a route distance that came from a real routing provider, decide
 * whether the destination is safely reachable without charging.
 * `estimate` is the result of estimateDrivableRange().
 */
export function assessReachability(distanceKm, estimate) {
  if (!estimate || !Number.isFinite(distanceKm)) return { known: false };
  const needsCharging = distanceKm > estimate.toReserveKm;
  return {
    known: true,
    needsCharging,
    shortfallKm: needsCharging ? Math.ceil(distanceKm - estimate.toReserveKm) : 0,
    marginKm: needsCharging ? 0 : Math.floor(estimate.toReserveKm - distanceKm),
  };
}
