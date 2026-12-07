import { initDashShell } from './dash-shell.js';
import { getBrands, getModels, getYears, getVariants, getSpecs } from './vehicle-catalog.js';
import { createCombobox } from './combobox.js';

// ============================================================
// EVora — Add Vehicle
// Guided Brand → Model → Year → Variant picker, now backed by
// searchable comboboxes (catalog search + free-typed custom
// values) with a live, read-only spec preview. All catalog/spec
// data comes from the local vehicle-catalog module (UI reference
// data only — see that file's header). No backend or Supabase
// calls are made here; "Save Vehicle" simulates a save for UX
// purposes only and does not persist anything yet.
// ============================================================

const STEP_ORDER = ['brand', 'model', 'year', 'variant'];
const STEP_NOUN = { brand: 'brand', model: 'model', year: 'year', variant: 'variant' };
const LOCK_PLACEHOLDER = {
  model: 'Select a brand first',
  year: 'Select a model first',
  variant: 'Select a year first',
};

const els = {};
const combos = {};
const touched = { brand: false, model: false, year: false, variant: false };

function cacheEls() {
  STEP_ORDER.forEach((step) => {
    els[step] = {
      vstep: document.querySelector(`.vstep[data-step="${step}"]`),
      wrap: document.getElementById(`${step}Wrap`),
      input: document.getElementById(`${step}Input`),
      clearBtn: document.getElementById(`${step}Clear`),
      listbox: document.getElementById(`${step}Listbox`),
      hint: document.querySelector(`[data-error-for="${step}"]`),
    };
  });
  els.form = document.getElementById('addVehicleForm');
  els.errorSummary = document.getElementById('formErrorSummary');
  els.errorSummaryText = document.getElementById('formErrorSummaryText');
  els.saveBtn = document.getElementById('saveVehicleBtn');
  els.nickname = document.getElementById('nickname');
  els.regNumber = document.getElementById('regNumber');
  els.primaryToggle = document.getElementById('primaryToggle');
  els.specEmpty = document.getElementById('specEmpty');
  els.specFilled = document.getElementById('specFilled');
  els.specVehicleName = document.getElementById('specVehicleName');
  els.specVehicleSub = document.getElementById('specVehicleSub');
  els.specGrid = document.getElementById('specGrid');
  els.toast = document.getElementById('toast');
  els.vehicleFormCard = document.getElementById('vehicleInfoCard');
}

// state[step] is either null (empty) or { value, label, custom }
const state = { brand: null, model: null, year: null, variant: null };

// simulated network latency for populating each cascading step —
// gives the skeleton loader something real to show
const LOAD_DELAY = 380;
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function setStepStatus(step, status) {
  const v = els[step].vstep;
  if (!v) return;
  v.classList.remove('is-active', 'is-done', 'is-invalid');
  if (status) v.classList.add(status);
}

function clearFieldError(step) {
  els[step].input.classList.remove('is-invalid');
  els[step].input.setAttribute('aria-invalid', 'false');
  els[step].hint?.classList.remove('is-shown');
  els[step].hint?.setAttribute('aria-hidden', 'true');
}

function showFieldError(step) {
  els[step].input.classList.add('is-invalid');
  els[step].input.setAttribute('aria-invalid', 'true');
  els[step].hint?.classList.add('is-shown');
  els[step].hint?.setAttribute('aria-hidden', 'false');
  setStepStatus(step, 'is-invalid');
}

async function loadStepOptions(step, options, placeholder) {
  const combo = combos[step];
  combo.setPlaceholder(placeholder);
  combo.setLoading(true);
  await delay(LOAD_DELAY);
  combo.setOptions(options);
  combo.setLoading(false);
  combo.enable();
}

function lockStep(step, placeholder) {
  combos[step].disable(placeholder);
  setStepStatus(step, null);
  clearFieldError(step);
}

function updateSaveEnabled() {
  const ready = state.brand && state.model && state.year && state.variant;
  // Save stays clickable even before completion so validation can
  // surface inline errors on attempt — but we still track readiness
  // for the spec preview and can use it for subtle affordances.
  els.saveBtn.dataset.ready = ready ? 'true' : 'false';
}

// ---------- cascading commit handlers ----------
async function afterBrandCommit(result) {
  state.brand = result;
  setStepStatus('brand', result ? 'is-done' : null);
  if (result) clearFieldError('brand');

  state.model = null; state.year = null; state.variant = null;
  lockStep('model', LOCK_PLACEHOLDER.model);
  lockStep('year', LOCK_PLACEHOLDER.year);
  lockStep('variant', LOCK_PLACEHOLDER.variant);
  hideSpec();
  updateSaveEnabled();
  if (!result) return;

  const models = getModels(result.value).map((m) => ({ value: m.id, label: m.name }));
  await loadStepOptions('model', models, 'Search models or type your own');
  setStepStatus('model', 'is-active');
  updateSaveEnabled();
  combos.model.focus();
}

async function afterModelCommit(result) {
  state.model = result;
  setStepStatus('model', result ? 'is-done' : null);
  if (result) clearFieldError('model');

  state.year = null; state.variant = null;
  lockStep('year', LOCK_PLACEHOLDER.year);
  lockStep('variant', LOCK_PLACEHOLDER.variant);
  hideSpec();
  updateSaveEnabled();
  if (!result || !state.brand) return;

  const years = getYears(state.brand.value, result.value).map((y) => ({ value: String(y), label: String(y) }));
  await loadStepOptions('year', years, 'Select a year or type your own');
  setStepStatus('year', 'is-active');
  updateSaveEnabled();
  combos.year.focus();
}

async function afterYearCommit(result) {
  state.year = result;
  setStepStatus('year', result ? 'is-done' : null);
  if (result) clearFieldError('year');

  state.variant = null;
  lockStep('variant', LOCK_PLACEHOLDER.variant);
  hideSpec();
  updateSaveEnabled();
  if (!result || !state.brand || !state.model) return;

  const variants = getVariants(state.brand.value, state.model.value, result.value).map((v) => ({ value: v, label: v }));
  await loadStepOptions('variant', variants, 'Search variants or type your own');
  setStepStatus('variant', 'is-active');
  updateSaveEnabled();
  combos.variant.focus();
}

function afterVariantCommit(result) {
  state.variant = result;
  setStepStatus('variant', result ? 'is-done' : null);
  if (result) clearFieldError('variant');
  else hideSpec();
  if (result) {
    renderSpec();
    // last step in the guided picker — move naturally into personalization
    els.nickname.focus();
  }
  updateSaveEnabled();
}

function onFieldBlurSettle(step) {
  return (result) => {
    touched[step] = true;
    if (!result && !combos[step].isDisabled()) {
      showFieldError(step);
    }
  };
}

// ---------- spec preview ----------
const SPEC_META = {
  battery: { label: 'Battery Capacity', icon: '<path d="M7 8h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Z"/><path d="M18 11h1.5a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H18"/><path d="M8 12h4"/>' },
  range: { label: 'Driving Range', icon: '<path d="M4 17 9 6l3 6 3-8 5 13"/><path d="M4 20h16"/>' },
  connector: { label: 'Connector Type', icon: '<circle cx="12" cy="10" r="6.5"/><path d="M9.5 8v2.5M14.5 8v2.5M12 14.5v3.5"/>' },
  maxAc: { label: 'Max AC Charging', icon: '<path d="M13 3 5 13.5h5.5L11 21l8-10.5h-5.5L13 3Z"/>' },
  maxDc: { label: 'Max DC Charging', icon: '<path d="M13 3 5 13.5h5.5L11 21l8-10.5h-5.5L13 3Z"/><circle cx="18.5" cy="6" r="3.2" fill="var(--porcelain)" stroke-width="1.3"/>' },
  drive: { label: 'Drive Type', icon: '<circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><circle cx="12" cy="7" r="2"/><path d="M12 9v4M9 17h6M10.6 8.4 8.4 15.4M13.4 8.4l2.2 7"/>' },
  power: { label: 'Power', icon: '<path d="M12 3v6M12 15v6M4.2 7.8l4.2 4.2M15.6 12l4.2 4.2M4.2 16.2l4.2-4.2M15.6 12l4.2-4.2"/>' },
  type: { label: 'Vehicle Type', icon: '<path d="M3 13.5 4.6 8.8A2 2 0 0 1 6.5 7.5h11a2 2 0 0 1 1.9 1.3l1.6 4.7"/><rect x="2.5" y="13.5" width="19" height="5" rx="1.5"/><circle cx="7" cy="18.5" r="1.6"/><circle cx="17" cy="18.5" r="1.6"/>' },
};
const SPEC_ORDER = ['battery', 'range', 'connector', 'maxAc', 'maxDc', 'drive', 'power', 'type'];

function hideSpec() {
  els.specFilled.setAttribute('hidden', '');
  els.specEmpty.removeAttribute('hidden');
  els.specEmpty.style.animation = 'none';
  void els.specEmpty.offsetWidth;
  els.specEmpty.style.animation = '';
}

function renderSpec() {
  if (!state.brand || !state.model || !state.year || !state.variant) { hideSpec(); return; }
  const specs = getSpecs(state.brand.value, state.model.value, state.year.value, state.variant.value);
  if (!specs) { hideSpec(); return; }

  els.specVehicleName.textContent = `${state.brand.label} ${state.model.label}`;
  els.specVehicleSub.textContent = `${state.year.label} · ${state.variant.label}`;

  els.specGrid.innerHTML = SPEC_ORDER.map((key) => `
    <div class="spec-item">
      <span class="spec-item-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${SPEC_META[key].icon}</svg></span>
      <span class="spec-item-label">${SPEC_META[key].label}</span>
      <span class="spec-item-value">${specs[key]}</span>
    </div>
  `).join('');

  els.specEmpty.setAttribute('hidden', '');
  els.specFilled.removeAttribute('hidden');
  // restart the entrance animation each time the selection completes
  els.specFilled.style.animation = 'none';
  void els.specFilled.offsetWidth;
  els.specFilled.style.animation = '';
}

// ---------- validation + submit ----------
function validate() {
  let firstInvalidStep = null;
  const missing = [];

  STEP_ORDER.forEach((step) => {
    const isMissing = !state[step];
    if (isMissing) {
      showFieldError(step);
      missing.push(step);
      if (!firstInvalidStep) firstInvalidStep = step;
    } else {
      clearFieldError(step);
      setStepStatus(step, 'is-done');
    }
  });

  if (missing.length) {
    const labels = { brand: 'Brand', model: 'Model', year: 'Year', variant: 'Variant' };
    els.errorSummaryText.textContent = `Please complete: ${missing.map((m) => labels[m]).join(', ')}.`;
    els.errorSummary.classList.add('is-shown');
    els.vehicleFormCard.classList.remove('is-shaking');
    void els.vehicleFormCard.offsetWidth;
    els.vehicleFormCard.classList.add('is-shaking');
    combos[firstInvalidStep].focus();
    return false;
  }

  els.errorSummary.classList.remove('is-shown');
  return true;
}

let toastTimer = null;
function showToast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('is-shown'), 3200);
}

async function onSubmit(e) {
  e.preventDefault();
  if (!validate()) return;

  const nickname = els.nickname.value.trim() || state.model.label;

  els.saveBtn.disabled = true;
  els.saveBtn.classList.add('is-loading');

  // Simulated save only — no backend/Supabase write happens here yet.
  await delay(900);

  showToast(`${nickname} added to your garage.`);
  setTimeout(() => { window.location.href = 'vehicles.html'; }, 850);
}

function setupToggleA11y() {
  els.primaryToggle?.addEventListener('change', (e) => {
    e.target.setAttribute('aria-checked', String(e.target.checked));
  });
}

function setupCombos() {
  STEP_ORDER.forEach((step) => {
    const { input, listbox, wrap, clearBtn } = els[step];
    combos[step] = createCombobox({
      input,
      listbox,
      wrap,
      clearBtn,
      customNoun: STEP_NOUN[step],
      onFocus: () => { touched[step] = true; },
      onBlurSettle: onFieldBlurSettle(step),
      onCommit:
        step === 'brand' ? afterBrandCommit :
        step === 'model' ? afterModelCommit :
        step === 'year' ? afterYearCommit :
        afterVariantCommit,
    });
  });
}

async function init() {
  const user = await initDashShell();
  if (!user) return;

  cacheEls();
  setupCombos();
  setStepStatus('brand', 'is-active');

  const brands = getBrands().map((b) => ({ value: b.id, label: b.name }));
  await loadStepOptions('brand', brands, 'Search brands or type your own');

  els.form.addEventListener('submit', onSubmit);
  setupToggleA11y();
  updateSaveEnabled();
}

init();
