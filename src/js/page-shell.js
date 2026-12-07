import { initDashShell } from './dash-shell.js';

// Dedicated feature pages (Journey Planner, Nearby Chargers, Vehicles,
// Charging History, Notifications, Settings) don't have page-specific
// data yet — each is a real, independently loadable route ready for its
// own feature build-out. For now they just need the shared auth guard,
// sidebar, and sign-out behavior.
initDashShell();
