import { defineConfig } from 'vite';
import { resolve } from 'path';

// EVora is a static multi-page site (no client-side JS framework needed).
// Each real route below maps to its own HTML file, giving true browser
// navigation, real URLs, and independently cacheable/bundled assets.
export default defineConfig({
  root: '.',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        signin: resolve(__dirname, 'signin.html'),
        createAccount: resolve(__dirname, 'create-account.html'),
        forgotPassword: resolve(__dirname, 'forgot-password.html'),
        checkEmail: resolve(__dirname, 'check-email.html'),
        resetPassword: resolve(__dirname, 'reset-password.html'),
        verifyEmail: resolve(__dirname, 'verify-email.html'),
        accountCreated: resolve(__dirname, 'account-created.html'),
        dashboard: resolve(__dirname, 'dashboard.html'),
        journeyPlanner: resolve(__dirname, 'journey-planner.html'),
        nearbyChargers: resolve(__dirname, 'nearby-chargers.html'),
        vehicles: resolve(__dirname, 'vehicles.html'),
        addVehicle: resolve(__dirname, 'add-vehicle.html'),
        chargingHistory: resolve(__dirname, 'charging-history.html'),
        notifications: resolve(__dirname, 'notifications.html'),
        settings: resolve(__dirname, 'settings.html'),
        changePassword: resolve(__dirname, 'change-password.html'),
      },
    },
  },
  server: {
    port: 5173,
    open: true,
  },
});
