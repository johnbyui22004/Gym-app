let supabaseClient = null;
let authMode = 'sign-in';
let authMessage = '';

function esc(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

function renderAuth() {
  const shell = document.querySelector('#auth-shell');
  if (!shell) return;
  const isSignIn = authMode === 'sign-in';
  shell.innerHTML = `<div class="auth-card">
    <div><p class="eyebrow">YOUR PRIVATE TRAINING LOG</p><h2>${isSignIn ? 'Welcome back' : 'Create your account'}</h2><p class="auth-copy">${isSignIn ? 'Sign in to access your saved nutrition, workouts, and bodyweight history.' : 'Create an account so your data is saved securely and available when you return.'}</p></div>
    ${supabaseClient ? `<form id="auth-form" class="auth-form"><div class="field"><label for="auth-email">Email</label><input id="auth-email" name="email" type="email" autocomplete="email" required /></div><div class="field"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" autocomplete="${isSignIn ? 'current-password' : 'new-password'}" minlength="6" required /><span class="field-help">Use at least 6 characters.</span></div><button class="button" type="submit">${isSignIn ? 'Sign in' : 'Create account'}</button></form>` : ''}
    ${authMessage ? `<p class="auth-message" role="alert">${esc(authMessage)}</p>` : ''}
    ${supabaseClient ? `<button class="text-button auth-switch" data-auth-mode="${isSignIn ? 'sign-up' : 'sign-in'}" type="button">${isSignIn ? 'New here? Create an account' : 'Already have an account? Sign in'}</button>` : ''}
  </div>`;
}

document.addEventListener('click', event => {
  const switchButton = event.target.closest('[data-auth-mode]');
  if (!switchButton) return;
  authMode = switchButton.dataset.authMode;
  authMessage = '';
  renderAuth();
});

document.addEventListener('submit', event => {
  if (event.target.id !== 'auth-form') return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  const request = authMode === 'sign-in'
    ? supabaseClient.auth.signInWithPassword({ email: data.email, password: data.password })
    : supabaseClient.auth.signUp({ email: data.email, password: data.password });
  authMessage = '';
  request.then(({ error, data: result }) => {
    if (error) { authMessage = error.message; renderAuth(); return; }
    if (authMode === 'sign-up' && !result.session) {
      authMessage = 'Account created. Check your email to confirm your account, then sign in.';
      renderAuth();
    }
  }).catch(() => {
    authMessage = 'Could not connect to Supabase. Check your project settings and try again.';
    renderAuth();
  });
});

async function bootstrapAuth() {
  const config = window.SUPABASE_CONFIG || {};
  if (!window.supabase?.createClient || !config.url || config.url.includes('YOUR_PROJECT') || !config.anonKey || config.anonKey.includes('YOUR_')) {
    authMessage = 'Add your Supabase project URL and anon key to supabase-config.js first.';
    renderAuth();
    return;
  }
  supabaseClient = window.supabase.createClient(config.url, config.anonKey);
  const { data } = await supabaseClient.auth.getSession();
  if (data.session) { window.location.replace('./index.html'); return; }
  supabaseClient.auth.onAuthStateChange((_event, session) => {
    if (session) window.location.replace('./index.html');
  });
  renderAuth();
}

bootstrapAuth();
