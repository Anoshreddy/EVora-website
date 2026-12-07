// ============================================================
// EVora — landing page interactivity
// Navbar scroll state, mobile menu, scroll reveals, hero visual,
// FAQ accordion, and the contact form's button state machine.
// ============================================================

// Update navbar for authenticated state.
//
// IMPORTANT: the Supabase client is loaded lazily on purpose instead of with a
// top-level `import { supabase } from './supabase.js'`. supabase.js calls
// createClient() the moment it is evaluated, and createClient() throws
// ("supabaseUrl is required.") when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
// are missing or invalid. With a static import that throw aborts this entire
// module before any of the code below runs, so the scroll-reveal observers are
// never created and every `.reveal` section stays at opacity:0 (a blank page
// under the navbar). The signed-in navbar state is only an enhancement, so it
// must never be able to stop the page from rendering.
async function checkNavbarAuth() {
  let supabase;
  try {
    ({ supabase } = await import('./supabase.js'));
  } catch (err) {
    console.warn(
      '[EVora] Supabase client unavailable — check VITE_SUPABASE_URL and ' +
      'VITE_SUPABASE_ANON_KEY in .env (restart the dev server after editing it). ' +
      'The navbar will stay in its signed-out state.',
      err
    );
    return;
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      const signinBtns = document.querySelectorAll('.nav-signin-btn, .mm-cta');
      signinBtns.forEach(btn => {
        btn.textContent = 'Sign Out';
        btn.setAttribute('href', '#');
        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          await supabase.auth.signOut();
          window.location.reload();
        });
      });
    }
  } catch (err) {
    console.warn('[EVora] Could not read auth session; navbar left in signed-out state.', err);
  }
}
checkNavbarAuth();


// Navbar scroll state
const navbar = document.getElementById('navbar');
window.addEventListener('scroll', () => {
  navbar.classList.toggle('scrolled', window.scrollY > 40);
}, {passive:true});

// Mobile menu
const navToggle = document.getElementById('navToggle');
const mobileMenu = document.getElementById('mobileMenu');
navToggle.addEventListener('click', () => {
  const isOpen = mobileMenu.classList.toggle('open');
  navToggle.setAttribute('aria-expanded', String(isOpen));
});
mobileMenu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
  mobileMenu.classList.remove('open');
  navToggle.setAttribute('aria-expanded', 'false');
}));

// Reveal on scroll
const revealEls = document.querySelectorAll('.reveal');
const io = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if(e.isIntersecting){ e.target.classList.add('in'); }
  });
}, {threshold:0.15});
revealEls.forEach(el => io.observe(el));

// Hero instrument route draw
const heroInstrument = document.getElementById('heroInstrument');
const ioHero = new IntersectionObserver((entries) => {
  entries.forEach(e => { if(e.isIntersecting){ e.target.classList.add('in'); } });
}, {threshold:0.3});
ioHero.observe(heroInstrument);

// Road Ahead — staggered reveal per row
const roadItems = document.querySelectorAll('.road-item');
const ioRoadItems = new IntersectionObserver((entries) => {
  entries.forEach(e => { if(e.isIntersecting){ e.target.classList.add('in'); } });
}, {threshold:0.2});
roadItems.forEach(el => ioRoadItems.observe(el));

// Road Ahead — subtle parallax on ghost numerals for depth
const roadGhosts = document.querySelectorAll('.road-ghost');
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if(roadGhosts.length && !prefersReducedMotion){
  let ticking = false;
  const updateGhostParallax = () => {
    const viewportH = window.innerHeight;
    roadGhosts.forEach(g => {
      const rect = g.parentElement.getBoundingClientRect();
      const center = rect.top + rect.height / 2;
      const offset = (center - viewportH / 2) * 0.06;
      g.style.transform = `translateY(${offset}px)`;
    });
    ticking = false;
  };
  window.addEventListener('scroll', () => {
    if(!ticking){ requestAnimationFrame(updateGhostParallax); ticking = true; }
  }, {passive:true});
  updateGhostParallax();
}

// Philosophy — single calm fade-in sequence, triggered once
const philEls = ['philEyebrow','philQuote','philAttr','philDivider','philSupport'].map(id => document.getElementById(id));
const ioPhil = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if(e.isIntersecting){
      philEls.forEach(el => el.classList.add('in'));
      ioPhil.disconnect();
    }
  });
}, {threshold:0.35});
ioPhil.observe(document.getElementById('philosophy'));

// FAQ accordion
document.querySelectorAll('.faq-q').forEach(btn => {
  btn.addEventListener('click', () => {
    const item = btn.closest('.faq-item');
    const wasOpen = item.classList.contains('open');
    document.querySelectorAll('.faq-item').forEach(i => i.classList.remove('open'));
    if(!wasOpen) item.classList.add('open');
  });
});

// Contact form — "Send Message" button state machine
// (idle -> sending -> success -> idle). This drives the button's own
// CSS classes; it does not depend on any external library. The 950ms
// timeout below is the "sending" placeholder for this prototype — when
// the real endpoint is wired up, replace it with the actual fetch/await
// call and only add 'is-success' once that call resolves with a 2xx
// response (and add an 'is-error' path of your own if it doesn't).
const contactForm = document.getElementById('contactForm');
if (contactForm) {
  contactForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const btn = document.getElementById('sendMessageBtn');
    const status = document.getElementById('sendMessageStatus');
    if (!btn || btn.classList.contains('is-sending') || btn.classList.contains('is-success')) {
      return;
    }

    btn.classList.add('is-sending');
    btn.disabled = true;
    if (status) status.textContent = 'Sending message…';

    window.setTimeout(() => {
      btn.classList.remove('is-sending');
      btn.classList.add('is-success');
      if (status) status.textContent = 'Message sent';

      window.setTimeout(() => {
        btn.classList.remove('is-success');
        btn.disabled = false;
        if (status) status.textContent = '';
      }, 3000);
    }, 950);
  });
}

