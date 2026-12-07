import { supabase } from './supabase.js';

// ============================================================
// EVora — Dashboard shell
// Shared across every page inside the dashboard (dashboard.html
// plus each dedicated feature page: journey-planner, nearby-
// chargers, vehicles, charging-history, notifications, settings).
// Handles the auth guard, sidebar/mobile-nav behavior, sign out,
// and populating [data-user-*] placeholders. Page-specific logic
// lives in each page's own small script.
// ============================================================

export function displayName(u) {
  if (!u) return 'there';
  return u.user_metadata?.full_name || u.email?.split('@')[0] || 'there';
}

function renderUser(user) {
  const avatarUrl = user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '';
  document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = displayName(user); });
  document.querySelectorAll('[data-user-email]').forEach((el) => { el.textContent = user?.email || ''; });
  document.querySelectorAll('[data-user-initial]').forEach((el) => {
    if (avatarUrl) {
      el.style.backgroundImage = `url("${avatarUrl}")`;
      el.textContent = '';
      el.classList.add('has-photo');
    } else {
      el.textContent = displayName(user).charAt(0).toUpperCase();
    }
  });
}

function setupSidebar() {
  const sidebar = document.getElementById('dashSidebar');
  const scrim = document.getElementById('dashScrim');
  if (!sidebar || !scrim) return;
  const open = () => { sidebar.classList.add('is-open'); scrim.classList.add('is-shown'); };
  const close = () => { sidebar.classList.remove('is-open'); scrim.classList.remove('is-shown'); };
  document.getElementById('menuOpenBtn')?.addEventListener('click', open);
  scrim.addEventListener('click', close);
  sidebar.querySelectorAll('a').forEach((a) => a.addEventListener('click', close));
}

/** Marks the nav link matching the current page as active (belt-and-braces
 *  alongside the is-active class already hardcoded per-page). */
function markActiveLink() {
  const current = window.location.pathname.split('/').pop() || 'dashboard.html';
  document.querySelectorAll('.dash-nav-link').forEach((a) => {
    const href = a.getAttribute('href');
    a.classList.toggle('is-active', href === current);
    if (href === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

/** Desktop-only collapsible sidebar. Persists the user's preference. */
function setupCollapse() {
  const shell = document.querySelector('.dash-shell');
  const btn = document.getElementById('sidebarCollapseBtn');
  if (!shell || !btn) return;

  const KEY = 'evora:sidebar-collapsed';
  const apply = (collapsed) => {
    shell.classList.toggle('is-sidebar-collapsed', collapsed);
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
  };

  apply(localStorage.getItem(KEY) === '1');

  btn.addEventListener('click', () => {
    const collapsed = !shell.classList.contains('is-sidebar-collapsed');
    apply(collapsed);
    localStorage.setItem(KEY, collapsed ? '1' : '0');
  });
}

/** Fades the main content in on load for a smooth page-to-page transition. */
function setupPageTransition() {
  const main = document.querySelector('.dash-main');
  if (!main) return;
  requestAnimationFrame(() => main.classList.add('is-ready'));
}

function setupSignOut() {
  document.querySelectorAll('[data-action="sign-out"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await supabase.auth.signOut();
      window.location.href = 'signin.html';
    });
  });
}

/**
 * Runs the auth guard, wires up shared shell behavior, and returns
 * the signed-in user (or null if redirected away). Every dashboard
 * page should call this before rendering its own content.
 */
export async function initDashShell() {
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') window.location.href = 'signin.html';
  });

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    window.location.href = 'signin.html';
    return null;
  }

  const user = session.user;
  renderUser(user);
  setupSidebar();
  setupSignOut();
  markActiveLink();
  setupCollapse();
  setupPageTransition();
  return user;
}
