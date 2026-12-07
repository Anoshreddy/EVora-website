# EVora — Landing Page & Authentication UI (v1)

Production-ready front end for EVora, covering the marketing landing page
and the full authentication flow. Built as a static multi-page site with
[Vite](https://vitejs.dev) — no framework runtime, no build-step surprises,
just fast HTML/CSS/JS with real routing between pages.

## What's included

**Landing page** (`index.html`)
Navbar, hero, "What We Do," Road Ahead, Philosophy, FAQ, final CTA, contact
form, and footer — with scroll reveals, a hero route-draw animation, and a
working FAQ accordion.

**Authentication pages** (each a real, independently loadable route):

| Page | File |
|---|---|
| Sign In | `signin.html` |
| Create Account | `create-account.html` |
| Forgot Password | `forgot-password.html` |
| Check Your Email | `check-email.html` |
| Reset Password | `reset-password.html` |
| Email Verification | `verify-email.html` |
| Account Created | `account-created.html` |

All pages share one visual language (tokens, type, buttons, motion) and are
linked together with real `<a href>` navigation and post-submit redirects —
not a JS-driven single-page screen switcher. This means every screen has
its own URL, works with the browser back/forward buttons, and can be deep
linked or bookmarked.

## Getting started

```bash
npm install
npm run dev       # starts a local dev server (http://localhost:5173)
npm run build     # production build → dist/
npm run preview   # serve the production build locally to sanity-check it
```

Requires Node.js 18+ and npm.

## Project structure

```
evora/
├── index.html                 # Landing page
├── signin.html                # Auth: Sign In
├── create-account.html        # Auth: Create Account
├── forgot-password.html       # Auth: Forgot Password
├── check-email.html           # Auth: Check Your Email
├── reset-password.html        # Auth: Reset Password
├── verify-email.html          # Auth: Email Verification
├── account-created.html       # Auth: Account Created
├── public/
│   └── favicon.svg
├── src/
│   ├── css/
│   │   ├── tokens.css         # Shared design tokens (colors, type, spacing)
│   │   ├── landing.css        # Landing-page-only styles
│   │   └── auth.css           # Shared styles for all 7 auth screens
│   └── js/
│       ├── landing.js         # Navbar, mobile menu, reveals, FAQ, contact form
│       └── auth.js            # Password toggles, strength meter, submit flow, toasts
├── vite.config.js             # Multi-page build config (one entry per route)
├── package.json
└── README.md
```

## How navigation works

- **Landing → Auth:** the navbar "Sign In" button and hero "Get Started"
  button link to `signin.html` and `create-account.html`.
- **Sign In ↔ Create Account ↔ Forgot Password:** real links between the
  three entry screens.
- **Create Account → Verify Email → Account Created:** on (simulated)
  successful submission, the page redirects to the next real route.
- **Forgot Password → Check Your Email → Sign In:** same pattern.
- **Reset Password:** a standalone screen (in production this is the page
  a user lands on from the emailed reset link); on submit it redirects
  back to Sign In.
- The email address a person enters is carried across pages via
  `sessionStorage` (see `src/js/auth.js`) so "Check your email" / "Verify
  your email" can display it back to them — the same thing a real backend
  session would do, without needing one for this UI-only build.

No backend is wired up yet. Form submissions simulate a short loading
state and then either show a toast or navigate to the next screen, so the
interaction design is fully in place for the next phase to connect to a
real auth API.

## Audit performed before packaging

- **Removed:** the JS-driven "preview bar" screen switcher (explicitly
  marked in the original file as a design-review aid, not product UI),
  the single-file 7-screens-in-one-page structure, inline `onsubmit`
  handlers, and all now-unused `data-screen` / `data-nav` / `data-goto`
  plumbing.
- **Fixed:** two malformed CSS fragments left over from the original
  single-file extraction (a stray `</style>` tag and a missing closing
  brace on the final media query) that were failing the production build.
- **Verified:** no duplicate element IDs on any page, every `<label for>`
  resolves to a real input, every internal `href` and `sessionStorage`-fed
  JS redirect resolves to a real file, no unused CSS class names between
  `landing.css` and `auth.css`, and no console-breaking null references
  (all page-specific JS blocks are guarded by element-existence checks so
  `auth.js` can be shared safely across all seven screens).
- **Accessibility:** icon-only buttons have `aria-label`s, the mobile menu
  toggle exposes `aria-expanded`/`aria-controls`, form inputs are properly
  labeled, `prefers-reduced-motion` is respected, and the contact form's
  status message is an `aria-live` region.
- **Build verification:** `npm install`, `npm run dev`, and `npm run
  build` all complete with zero errors. `npm run build` output was smoke
  tested with `npm run preview` — all 8 routes and both CSS/JS bundles
  return `200`.

## Known scope limitations (by design, for v1)

- The **Terms of Service** and **Privacy Policy** links (footer and the
  Create Account checkbox) point to `#` — those pages weren't part of this
  scope and shouldn't be faked with placeholder legal text. Point them at
  real pages when they exist.
- There is no backend/auth API integration. Every form "submits"
  successfully after a short simulated delay — replace the `setTimeout`
  blocks in `src/js/auth.js` with real `fetch`/API calls when the backend
  is ready (each spot is commented).
- "Continue with Google" is a stub that shows a toast; wire up real OAuth
  when ready.
- "Continue to EVora" on the Account Created screen redirects to the
  landing page, since no dashboard exists yet in this phase.

## Design tokens

All colors, fonts, and spacing live in `src/css/tokens.css` as CSS custom
properties (`--harbor`, `--charge`, `--porcelain`, etc.) so the next phase
can restyle globally from one place instead of hunting through component
files.
