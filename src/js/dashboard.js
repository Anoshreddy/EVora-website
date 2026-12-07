import { initDashShell, displayName } from './dash-shell.js';
import { getOnboardingState } from './onboarding.js';

// ============================================================
// EVora — Dashboard (home screen)
// The dashboard is a navigation hub, not a feature surface: it
// shows the signed-in user's own account info and links out to
// each dedicated feature page. No mock/preview data lives here —
// every value rendered below comes from the real Supabase auth
// session (and, where noted, real Supabase tables) for the
// signed-in user. Nothing here is ever fabricated: if a data
// source doesn't exist yet (e.g. the `vehicles` / `journeys`
// tables, or a profile-completion flag on the user), the related
// checklist item simply stays incomplete until that feature ships.
// ============================================================

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good Morning,';
  if (h < 18) return 'Good Afternoon,';
  return 'Good Evening,';
}

function renderGreeting() {
  const el = document.getElementById('greetingText');
  if (el) el.textContent = greeting();
}

function relativeTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------- Complete Your Setup checklist ----------
function renderChecklist(state) {
  const list = document.getElementById('onboardingChecklist');
  if (!list) return;

  const items = [
    { key: 'account', label: 'Account Created', done: state.account.done, href: null },
    { key: 'vehicle', label: 'Add Your First EV', done: state.vehicle.done, href: 'vehicles.html' },
    { key: 'journey', label: 'Plan Your First Journey', done: state.journey.done, href: 'journey-planner.html' },
    { key: 'profile', label: 'Complete Your Profile', done: state.profile.done, href: 'settings.html' },
  ];

  list.innerHTML = items.map((item) => {
    const doneClass = item.done ? 'is-done' : 'is-pending';
    const icon = item.done
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>'
      : '';
    const inner = `
      <span class="checklist-icon">${icon}</span>
      <span class="checklist-label">${item.label}</span>
    `;
    return item.href && !item.done
      ? `<li class="checklist-item ${doneClass}"><a href="${item.href}" style="display:flex;align-items:center;gap:12px;width:100%;">${inner}</a></li>`
      : `<li class="checklist-item ${doneClass}">${inner}</li>`;
  }).join('');
}

// ---------- Recent Activity ----------
function renderRecentActivity(user, state) {
  const list = document.getElementById('recentActivity');
  if (!list) return;

  const icons = {
    signin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5.5A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3H9"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
    profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.5 3.5-6 8-6s8 2.5 8 6"/></svg>',
    vehicle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13.5 4.6 8.8A2 2 0 0 1 6.5 7.5h11a2 2 0 0 1 1.9 1.3l1.6 4.7"/><rect x="2.5" y="13.5" width="19" height="5" rx="1.5"/><circle cx="7" cy="18.5" r="1.6"/><circle cx="17" cy="18.5" r="1.6"/></svg>',
    journey: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.2 17.8 15.8 6.2"/></svg>',
  };

  const entries = [];
  if (user.last_sign_in_at) {
    entries.push({ icon: icons.signin, text: 'Last sign in', time: user.last_sign_in_at });
  }
  if (user.user_metadata?.profile_updated_at) {
    entries.push({ icon: icons.profile, text: 'Profile updated', time: user.user_metadata.profile_updated_at });
  }
  if (state.vehicle.done) {
    entries.push({ icon: icons.vehicle, text: 'Vehicle added', time: state.vehicle.at });
  }
  if (state.journey.done) {
    entries.push({ icon: icons.journey, text: 'Journey planned', time: state.journey.at });
  }

  entries.sort((a, b) => new Date(b.time) - new Date(a.time));

  if (!entries.length) {
    list.innerHTML = '<li class="activity-empty">No recent activity yet.</li>';
    return;
  }

  list.innerHTML = entries.slice(0, 4).map((e) => `
    <li class="activity-item">
      <span class="activity-icon">${e.icon}</span>
      <span>
        <div class="activity-text">${e.text}</div>
        <div class="activity-time">${relativeTime(e.time)}</div>
      </span>
    </li>
  `).join('');
}

async function renderProgressSection(user) {
  const state = await getOnboardingState(user);
  const onboardingComplete = state.profile.done && state.vehicle.done && state.journey.done;

  const checklistEl = document.getElementById('onboardingChecklist');
  const activityEl = document.getElementById('recentActivity');
  const titleEl = document.getElementById('progressTitle');
  const subEl = document.getElementById('progressSub');
  const meterEl = document.getElementById('progressMeter');
  const meterFillEl = document.getElementById('progressMeterFill');
  const meterLabelEl = document.getElementById('progressMeterLabel');

  if (onboardingComplete) {
    renderRecentActivity(user, state);
    checklistEl?.setAttribute('hidden', '');
    activityEl?.removeAttribute('hidden');
    meterEl?.setAttribute('hidden', '');
    if (titleEl) titleEl.innerHTML = 'Recent <em>Activity</em>';
    if (subEl) subEl.textContent = 'Your latest account and journey updates';
  } else {
    const steps = [state.account, state.vehicle, state.journey, state.profile];
    const doneCount = steps.filter((s) => s.done).length;
    if (meterFillEl) meterFillEl.style.width = `${(doneCount / steps.length) * 100}%`;
    if (meterLabelEl) meterLabelEl.textContent = `${doneCount} of ${steps.length} setup steps completed`;
    meterEl?.removeAttribute('hidden');

    renderChecklist(state);
    activityEl?.setAttribute('hidden', '');
    checklistEl?.removeAttribute('hidden');
    if (titleEl) titleEl.innerHTML = 'Complete Your <em>Setup</em>';
    if (subEl) subEl.textContent = 'A few quick steps to get the most out of EVora';
  }

  return state;
}

// ---------- Toast ----------
let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-shown'), 3200);
}

// ---------- Quick Actions ----------
// Vehicles and Nearby Chargers stay fully enabled and just reword
// their subtitle to match onboarding state. Journey Planner is the
// only card that's actually gated: without a vehicle on file it's
// locked, and clicking it redirects to Vehicles with an explanatory
// toast instead of opening the planner.
const JOURNEY_CHEVRON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
const JOURNEY_LOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

function renderQuickActions(state) {
  const vehiclesSub = document.getElementById('quickVehiclesSub');
  const chargersSub = document.getElementById('quickChargersSub');
  const journeyCard = document.getElementById('quickJourneyCard');
  const journeySub = document.getElementById('quickJourneySub');
  const journeyTrailIcon = document.getElementById('quickJourneyTrailIcon');

  if (vehiclesSub) vehiclesSub.textContent = state.vehicle.done ? 'Manage your garage' : 'Add your first EV';
  if (chargersSub) chargersSub.textContent = state.vehicle.done ? 'Find compatible chargers near you' : 'Browse chargers near you';

  if (!journeyCard) return;

  if (state.vehicle.done) {
    journeyCard.classList.remove('is-locked');
    journeyCard.href = 'journey-planner.html';
    journeyCard.removeAttribute('aria-disabled');
    journeyCard.dataset.locked = 'false';
    if (journeySub) journeySub.textContent = 'Plan your next route';
    if (journeyTrailIcon) journeyTrailIcon.innerHTML = JOURNEY_CHEVRON_SVG;
  } else {
    journeyCard.classList.add('is-locked');
    journeyCard.href = 'vehicles.html';
    journeyCard.setAttribute('aria-disabled', 'true');
    journeyCard.dataset.locked = 'true';
    if (journeySub) journeySub.textContent = 'Add an EV first';
    if (journeyTrailIcon) journeyTrailIcon.innerHTML = JOURNEY_LOCK_SVG;
  }
}

function setupJourneyCardGuard() {
  const journeyCard = document.getElementById('quickJourneyCard');
  if (!journeyCard) return;

  journeyCard.addEventListener('click', (e) => {
    if (journeyCard.dataset.locked !== 'true') return;
    e.preventDefault();
    showToast('Add your first EV to unlock Journey Planner.');
    setTimeout(() => { window.location.href = 'vehicles.html'; }, 900);
  });
}

// ---------- Hero CTA ----------
// "Plan Journey" must respect onboarding: journey planning requires
// a vehicle on file. Until one exists, the CTA redirects to Vehicles
// instead and explains why, rather than opening the Journey Planner.
function renderHeroCta(user, state) {
  const cta = document.getElementById('heroPlanBtn');
  const ctaNote = document.getElementById('ctaNote');
  if (!cta) return;

  if (state.vehicle.done) {
    cta.href = 'journey-planner.html';
    cta.querySelector('[data-cta-label]').textContent = 'Plan Journey';
    if (ctaNote) ctaNote.textContent = `Ready when you are, ${displayName(user)}.`;
  } else {
    cta.href = 'vehicles.html';
    cta.querySelector('[data-cta-label]').textContent = 'Add Your First EV';
    if (ctaNote) ctaNote.textContent = 'Add your first EV before planning a journey.';
  }
}

async function init() {
  const user = await initDashShell();
  if (!user) return;

  renderGreeting();
  setupJourneyCardGuard();

  const state = await renderProgressSection(user);
  renderHeroCta(user, state);
  renderQuickActions(state);
}

init();
