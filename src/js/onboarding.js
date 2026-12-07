import { supabase } from './supabase.js';

// ============================================================
// EVora — Onboarding state
// Single source of truth for "has the user actually done this
// yet?" so the dashboard checklist, the hero CTA, and the Journey
// Planner guard all agree on the same real data. Nothing here is
// ever fabricated: if a data source doesn't exist yet (e.g. the
// `vehicles` / `journeys` tables, or a profile-completion flag on
// the user), the related step simply stays incomplete until that
// feature ships.
// ============================================================

// The query is written defensively so it silently resolves to
// "nothing yet" instead of throwing, both now (table missing) and
// once the tables are created (real rows).
async function latestRow(table, userId) {
  try {
    const { data, error } = await supabase
      .from(table)
      .select('id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error || !data || !data.length) return null;
    return data[0];
  } catch {
    return null;
  }
}

/** Real, non-fabricated onboarding state for the signed-in user. */
export async function getOnboardingState(user) {
  const [vehicle, journey] = await Promise.all([
    latestRow('vehicles', user.id),
    latestRow('journeys', user.id),
  ]);

  return {
    account: { done: true },
    profile: { done: user.user_metadata?.profile_completed === true },
    vehicle: { done: !!vehicle, at: vehicle?.created_at || null },
    journey: { done: !!journey, at: journey?.created_at || null },
  };
}

/** Lightweight check used by pages that only need the vehicle gate
 *  (e.g. Journey Planner) without pulling the full onboarding state. */
export async function hasVehicle(userId) {
  return !!(await latestRow('vehicles', userId));
}

/** Real, non-fabricated list of the signed-in user's saved vehicles,
 *  newest first. Written defensively (like latestRow above) so it
 *  resolves to an empty array — never throws, never invents rows —
 *  both if the `vehicles` table doesn't exist yet and once it does.
 *  Column names aren't assumed beyond the minimum; callers should
 *  read fields defensively too, since the real schema may evolve. */
export async function getVehicles(userId) {
  try {
    const { data, error } = await supabase
      .from('vehicles')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data;
  } catch {
    return [];
  }
}

/** Same query as getVehicles(), but reports *why* nothing came back so
 *  the Journey Planner can tell an empty garage apart from a database
 *  problem or an expired session. getVehicles() is left untouched for
 *  existing callers.
 *
 *  Resolves to one of:
 *    { status: 'ok',    vehicles: [...] }           (array may be empty)
 *    { status: 'auth',  vehicles: [], error }       (401/403, expired JWT)
 *    { status: 'error', vehicles: [], error }       (network, missing
 *                                                    table, RLS, etc.)
 *  Never throws and never invents rows. */
export async function fetchVehicles(userId) {
  try {
    const { data, error, status } = await supabase
      .from('vehicles')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      const text = `${error.code || ''} ${error.message || ''}`;
      const isAuth =
        status === 401 || status === 403 ||
        /PGRST30[0-9]|jwt|not authenticated|invalid token|expired/i.test(text);
      return { status: isAuth ? 'auth' : 'error', vehicles: [], error };
    }
    return { status: 'ok', vehicles: Array.isArray(data) ? data : [] };
  } catch (error) {
    return { status: 'error', vehicles: [], error };
  }
}
