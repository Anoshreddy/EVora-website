import { supabase } from './supabase.js';

// ============================================================
// EVora — shared authentication screen behavior
// Loaded on every auth page (sign in, create account, forgot
// password, check email, reset password, verify email, account
// created). Each block below no-ops safely if its elements
// aren't present on the current page, so a single file can be
// shared across all seven real routes without duplication.
// ============================================================

const EMAIL_KEY = 'evora:lastEmail';

function getStoredEmail() {
  try {
    return sessionStorage.getItem(EMAIL_KEY) || 'you@company.com';
  } catch {
    return 'you@company.com';
  }
}

function storeEmail(email) {
  if (!email) return;
  try {
    sessionStorage.setItem(EMAIL_KEY, email);
  } catch {
    /* sessionStorage unavailable (e.g. private mode) — safe to ignore */
  }
}

// Fill any element marked with [data-email-target] with the last
// known email address (carried across pages via sessionStorage).
document.querySelectorAll('[data-email-target]').forEach((el) => {
  el.textContent = getStoredEmail();
});

// ---------- password show/hide ----------
document.querySelectorAll('.field-toggle').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.getAttribute('data-toggle-for'));
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.classList.toggle('is-visible', show);
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
});

// ---------- toast ----------
const toast = document.getElementById('toast');
const toastMsg = document.getElementById('toastMsg');
let toastTimer;
function showToast(msg) {
  if (!toast || !toastMsg) return;
  toastMsg.textContent = msg;
  toast.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-shown'), 2600);
}

// ---------- generic loading-state helper ----------
function setLoading(btn, isLoading) {
  if (!btn) return;
  const label = btn.querySelector('.btn-label');
  if (isLoading) {
    if (!btn.hasAttribute('data-original-text') && label) {
      btn.setAttribute('data-original-text', label.textContent);
    }
    btn.classList.add('is-loading');
    btn.disabled = true;
    if (label) label.textContent = btn.getAttribute('data-loading-text') || label.textContent;
  } else {
    btn.classList.remove('is-loading');
    btn.disabled = false;
    if (label && btn.hasAttribute('data-original-text')) {
      label.textContent = btn.getAttribute('data-original-text');
    }
  }
}

// ---------- Auth Session Guard ----------
// For signin/create-account, if already logged in, redirect to index.html.
supabase.auth.getSession().then(({ data: { session } }) => {
  const isAuthPage = document.getElementById('screen-signin') || document.getElementById('screen-create');
  if (session && isAuthPage) {
    window.location.href = 'dashboard.html';
  }
});

// ---------- Sign In ----------
const signinForm = document.getElementById('screen-signin');
if (signinForm) {
  signinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const emailInput = document.getElementById('si-email');
    const passInput = document.getElementById('si-pass');
    const email = emailInput ? emailInput.value.trim() : '';
    const password = passInput ? passInput.value : '';
    if (email) storeEmail(email);

    const btn = signinForm.querySelector('button[type="submit"]');
    setLoading(btn, true);

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(btn, false);

    if (error) {
      if (emailInput) emailInput.classList.add('is-invalid');
      if (passInput) passInput.classList.add('is-invalid');
      showToast(error.message);
    } else {
      window.location.href = 'dashboard.html';
    }
  });
}

// ---------- Create Account ----------
const createForm = document.getElementById('screen-create');
if (createForm) {
  const caName = document.getElementById('ca-name');
  const caPass = document.getElementById('ca-pass');
  const caConfirm = document.getElementById('ca-confirm');
  const caHint = document.getElementById('ca-match-hint');

  function checkCaMatch() {
    if (!caConfirm.value) {
      caHint.style.display = 'none';
      caConfirm.classList.remove('is-valid', 'is-invalid');
      return;
    }
    const match = caPass.value === caConfirm.value;
    caHint.style.display = 'block';
    caHint.textContent = match ? 'Passwords match' : 'Passwords do not match';
    caHint.className = 'field-hint ' + (match ? 'is-ok' : 'is-error');
    caConfirm.classList.toggle('is-valid', match);
    caConfirm.classList.toggle('is-invalid', !match);
  }
  caPass.addEventListener('input', checkCaMatch);
  caConfirm.addEventListener('input', checkCaMatch);

  createForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const emailInput = document.getElementById('ca-email');
    const email = emailInput ? emailInput.value.trim() : '';
    const password = caPass.value;
    const fullName = caName ? caName.value.trim() : '';

    if (email) storeEmail(email);
    if (password !== caConfirm.value) { checkCaMatch(); return; }

    const btn = createForm.querySelector('button[type="submit"]');
    setLoading(btn, true);

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${window.location.origin}/account-created.html`
      }
    });

    setLoading(btn, false);

    if (error) {
      showToast(error.message);
    } else {
      window.location.href = 'verify-email.html';
    }
  });
}

// ---------- Forgot Password ----------
const forgotForm = document.getElementById('screen-forgot');
if (forgotForm) {
  forgotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const emailInput = document.getElementById('fp-email');
    const email = emailInput ? emailInput.value.trim() : '';
    if (email) storeEmail(email);
    
    const btn = forgotForm.querySelector('button[type="submit"]');
    setLoading(btn, true);

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password.html`,
    });

    setLoading(btn, false);

    if (error) {
      showToast(error.message);
    } else {
      window.location.href = 'check-email.html';
    }
  });
}

// ---------- Check Your Email / Verify Email: resend cooldown ----------
function wireResend(btnId, noteId, verb, actionFn) {
  const btn = document.getElementById(btnId);
  const note = document.getElementById(noteId);
  if (!btn || !note) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    
    const email = getStoredEmail();
    const success = await actionFn(email);
    if (!success) {
      btn.disabled = false;
      return;
    }

    showToast(`${verb} email resent`);
    let seconds = 30;
    const tick = () => {
      note.innerHTML = `You can resend again in <b>${seconds}s</b>`;
      if (seconds <= 0) {
        note.textContent = '';
        btn.disabled = false;
        return;
      }
      seconds -= 1;
      setTimeout(tick, 1000);
    };
    tick();
  });
}
wireResend('ce-resend', 'ce-resend-note', 'Reset', async (email) => {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password.html`,
  });
  if (error) showToast(error.message);
  return !error;
});
wireResend('ve-resend', 've-resend-note', 'Verification', async (email) => {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: `${window.location.origin}/account-created.html` }
  });
  if (error) showToast(error.message);
  return !error;
});

// ---------- Reset Password: strength meter ----------
const rpPass = document.getElementById('rp-pass');
if (rpPass) {
  const bars = document.querySelectorAll('#rp-strength .strength-bars i');
  const strengthText = document.getElementById('rp-strength-text');
  const reqEls = {
    len: document.querySelector('[data-req="len"]'),
    upper: document.querySelector('[data-req="upper"]'),
    num: document.querySelector('[data-req="num"]'),
    sym: document.querySelector('[data-req="sym"]'),
  };
  const strengthMeta = [
    { label: '—', color: 'var(--hairline)' },
    { label: 'Weak', color: 'var(--alert)' },
    { label: 'Fair', color: 'var(--amber)' },
    { label: 'Good', color: '#3EA37A' },
    { label: 'Strong', color: 'var(--confirm)' },
  ];
  function evalStrength() {
    const v = rpPass.value;
    const checks = {
      len: v.length >= 8,
      upper: /[A-Z]/.test(v),
      num: /[0-9]/.test(v),
      sym: /[^A-Za-z0-9]/.test(v),
    };
    let score = Object.keys(checks).filter((k) => checks[k]).length;
    if (!v) score = 0;
    Object.keys(checks).forEach((k) => reqEls[k] && reqEls[k].classList.toggle('is-met', checks[k]));
    bars.forEach((bar, i) => { bar.style.background = i < score ? strengthMeta[score].color : 'var(--hairline)'; });
    if (strengthText) {
      strengthText.textContent = strengthMeta[score].label;
      strengthText.style.color = score ? strengthMeta[score].color : 'var(--fog)';
    }
  }
  rpPass.addEventListener('input', evalStrength);
  evalStrength();

  const resetForm = document.getElementById('screen-reset');
  
  // Wait for session to be established via hash token on load
  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      // Session is established for password reset
    }
  });

  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pass = rpPass.value;
    const confirmInput = document.getElementById('rp-confirm');
    if (pass !== confirmInput.value) {
      confirmInput.classList.add('is-invalid');
      showToast('Passwords do not match');
      return;
    }
    confirmInput.classList.remove('is-invalid');
    
    const btn = resetForm.querySelector('button[type="submit"]');
    setLoading(btn, true);

    const { error } = await supabase.auth.updateUser({ password: pass });
    
    setLoading(btn, false);

    if (error) {
      showToast(error.message);
    } else {
      showToast('Password updated');
      // Sign out so they have to sign in with the new password
      await supabase.auth.signOut();
      window.location.href = 'signin.html';
    }
  });
}

// ---------- Email Verification ----------
const veContinue = document.getElementById('ve-continue');
if (veContinue) {
  veContinue.addEventListener('click', async () => {
    setLoading(veContinue, true);
    // Let's check if they have a session now (maybe they clicked link on another tab)
    const { data: { session } } = await supabase.auth.getSession();
    setLoading(veContinue, false);
    
    // We can't perfectly know if verified just from session in current tab 
    // without fetching user, but checking session is a reasonable approximation
    if (session) {
      window.location.href = 'account-created.html';
    } else {
      showToast('Waiting for verification. Please click the link in your email.');
    }
  });
}

// ---------- Account Created ----------
const successContinue = document.getElementById('success-continue');
if (successContinue) {
  successContinue.addEventListener('click', () => {
    setLoading(successContinue, true);
    window.location.href = 'dashboard.html';
  });
}

// ---------- Google OAuth ----------
document.querySelectorAll('[data-action="google"]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/dashboard.html`,
      },
    });
    if (error) showToast(error.message);
  });
});
