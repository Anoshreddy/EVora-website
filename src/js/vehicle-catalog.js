// ============================================================
// EVora — Vehicle catalog (UI reference data only)
// Powers the guided Brand → Model → Year → Variant picker on the
// Add Vehicle page. This is static, hand-authored placeholder data
// for populating the cascading selects and the read-only spec
// preview — it is NOT a backend, NOT fetched from any API, and
// NOT connected to Supabase. Real catalog + spec data will replace
// this once the vehicles backend exists.
// ============================================================

const TIER_MULTIPLIER = {
  'Standard Range': { battery: 1, range: 1, dcBoost: 0 },
  'Long Range': { battery: 1.28, range: 1.32, dcBoost: 25 },
};

function buildVariant(base, tierName) {
  const t = TIER_MULTIPLIER[tierName];
  return {
    name: tierName,
    specs: {
      battery: `${(base.batteryKwh * t.battery).toFixed(1)} kWh`,
      range: `${Math.round(base.rangeKm * t.range)} km`,
      connector: base.connector,
      maxAc: `${base.acKw} kW`,
      maxDc: `${base.dcKw + t.dcBoost} kW`,
      drive: base.drive,
      power: `${Math.round(base.power * (tierName === 'Long Range' ? 1.12 : 1))} bhp`,
      type: base.type,
    },
  };
}

function buildModel(name, base, years = [2024, 2025]) {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    years: years.map((year) => ({
      year,
      variants: ['Standard Range', 'Long Range'].map((tier) => buildVariant(base, tier)),
    })),
  };
}

export const VEHICLE_CATALOG = [
  {
    id: 'tata',
    name: 'Tata Motors',
    models: [
      buildModel('Nexon EV', { batteryKwh: 40.5, rangeKm: 465, connector: 'CCS2', acKw: 7.2, dcKw: 60, drive: 'FWD', power: 143, type: 'Compact SUV' }),
      buildModel('Curvv EV', { batteryKwh: 45.0, rangeKm: 502, connector: 'CCS2', acKw: 7.2, dcKw: 70, drive: 'FWD', power: 165, type: 'Coupe SUV' }),
    ],
  },
  {
    id: 'mahindra',
    name: 'Mahindra',
    models: [
      buildModel('XUV400', { batteryKwh: 39.4, rangeKm: 456, connector: 'CCS2', acKw: 7.2, dcKw: 50, drive: 'FWD', power: 150, type: 'Compact SUV' }),
      buildModel('BE 6', { batteryKwh: 59.0, rangeKm: 556, connector: 'CCS2', acKw: 11.0, dcKw: 175, drive: 'RWD', power: 231, type: 'SUV Coupe' }),
    ],
  },
  {
    id: 'mg',
    name: 'MG Motor',
    models: [
      buildModel('Windsor EV', { batteryKwh: 38.0, rangeKm: 449, connector: 'CCS2', acKw: 7.4, dcKw: 60, drive: 'FWD', power: 136, type: 'Crossover' }),
      buildModel('ZS EV', { batteryKwh: 50.3, rangeKm: 461, connector: 'CCS2', acKw: 7.4, dcKw: 76, drive: 'FWD', power: 174, type: 'SUV' }),
    ],
  },
  {
    id: 'hyundai',
    name: 'Hyundai',
    models: [
      buildModel('Ioniq 5', { batteryKwh: 72.6, rangeKm: 631, connector: 'CCS2', acKw: 11.0, dcKw: 175, drive: 'AWD', power: 305, type: 'Midsize SUV' }),
      buildModel('Kona Electric', { batteryKwh: 48.4, rangeKm: 490, connector: 'CCS2', acKw: 7.2, dcKw: 60, drive: 'FWD', power: 136, type: 'Compact SUV' }),
    ],
  },
  {
    id: 'kia',
    name: 'Kia',
    models: [
      buildModel('EV6', { batteryKwh: 77.4, rangeKm: 663, connector: 'CCS2', acKw: 11.0, dcKw: 235, drive: 'AWD', power: 325, type: 'Crossover' }),
      buildModel('EV9', { batteryKwh: 99.8, rangeKm: 561, connector: 'CCS2', acKw: 11.0, dcKw: 210, drive: 'AWD', power: 379, type: 'Full-size SUV' }),
    ],
  },
  {
    id: 'byd',
    name: 'BYD',
    models: [
      buildModel('Atto 3', { batteryKwh: 60.5, rangeKm: 521, connector: 'CCS2', acKw: 7.0, dcKw: 88, drive: 'FWD', power: 201, type: 'Compact SUV' }),
      buildModel('Seal', { batteryKwh: 82.5, rangeKm: 650, connector: 'CCS2', acKw: 11.0, dcKw: 150, drive: 'AWD', power: 523, type: 'Sedan' }),
    ],
  },
];

export function getBrands() {
  return VEHICLE_CATALOG.map((b) => ({ id: b.id, name: b.name }));
}
export function getModels(brandId) {
  const brand = VEHICLE_CATALOG.find((b) => b.id === brandId);
  return brand ? brand.models.map((m) => ({ id: m.id, name: m.name })) : [];
}
export function getYears(brandId, modelId) {
  const model = VEHICLE_CATALOG.find((b) => b.id === brandId)?.models.find((m) => m.id === modelId);
  return model ? model.years.map((y) => y.year) : [];
}
export function getVariants(brandId, modelId, year) {
  const model = VEHICLE_CATALOG.find((b) => b.id === brandId)?.models.find((m) => m.id === modelId);
  const yearEntry = model?.years.find((y) => y.year === Number(year));
  return yearEntry ? yearEntry.variants.map((v) => v.name) : [];
}
export function getSpecs(brandId, modelId, year, variantName) {
  const model = VEHICLE_CATALOG.find((b) => b.id === brandId)?.models.find((m) => m.id === modelId);
  const yearEntry = model?.years.find((y) => y.year === Number(year));
  return yearEntry?.variants.find((v) => v.name === variantName)?.specs || null;
}
export function getBrandName(brandId) {
  return VEHICLE_CATALOG.find((b) => b.id === brandId)?.name || '';
}
export function getModelName(brandId, modelId) {
  return VEHICLE_CATALOG.find((b) => b.id === brandId)?.models.find((m) => m.id === modelId)?.name || '';
}
