const STORAGE_KEY = 'training-log-v1';

const defaultState = {
  foodEntries: [],
  savedFoods: [],
  workouts: [],
  exercises: [],
  sets: [],
  bodyweights: []
};

let state = loadLocalState();
let supabaseClient = null;
let currentUser = null;
let authReady = false;
let authMode = 'sign-in';
let authMessage = '';
let currentView = 'nutrition';
let selectedFoodDate = today();
let savedFoodQuery = '';

function loadLocalState() {
  try { return { ...defaultState, ...(JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}) }; }
  catch { return { ...defaultState }; }
}

async function saveState() {
  if (!supabaseClient || !currentUser) return;
  const { error } = await supabaseClient.from('user_data').upsert({ user_id: currentUser.id, data: state, updated_at: new Date().toISOString() });
  if (error) console.error('Could not save user data:', error.message);
}

async function loadUserState(user) {
  const { data, error } = await supabaseClient.from('user_data').select('data').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  const localState = loadLocalState();
  if (data?.data) {
    state = { ...defaultState, ...data.data };
  } else {
    state = localState;
    await saveState();
  }
  localStorage.removeItem(STORAGE_KEY);
}
function uid() { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function esc(value = '') { return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char])); }
function today() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
function formatDate(value) { return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
function empty(message) { return `<div class="empty">${esc(message)}</div>`; }
function foodEntriesForDate(date) { return state.foodEntries.filter(item => item.date === date); }
function macroLine(item) {
  const parts = [];
  if (item.calories) parts.push(`${item.calories} calories`);
  if (item.protein) parts.push(`${item.protein}g protein`);
  if (item.carbs) parts.push(`${item.carbs}g carbs`);
  if (item.fats) parts.push(`${item.fats}g fat`);
  if (item.fiber) parts.push(`${item.fiber}g fiber`);
  return parts.join(' · ');
}
function mealLabel(value) { return ({ breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }[value] || 'Uncategorized'); }
function servingLabel(item) { return item.servingSize || '1 serving'; }
function mealOptionsMarkup(selected = 'breakfast') {
  return ['breakfast', 'lunch', 'dinner'].map(meal => `<option value="${meal}"${selected === meal ? ' selected' : ''}>${mealLabel(meal)}</option>`).join('');
}
function nutritionSummaryMarkup(entries) {
  const totals = ['calories', 'protein', 'carbs', 'fats', 'fiber'].reduce((result, key) => {
    result[key] = entries.reduce((sum, item) => sum + Number(item[key] || 0), 0);
    return result;
  }, {});
  return `<div class="nutrition-totals" id="nutrition-summary"><strong>${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</strong><span>·</span><span>${totals.calories} calories</span><span>·</span><span>${totals.protein}g protein</span><span>·</span><span>${totals.carbs}g carbs</span><span>·</span><span>${totals.fats}g fat</span><span>·</span><span>${totals.fiber}g fiber</span></div>`;
}

function authMarkup() {
  if (!authReady) return '<section class="auth-card"><p class="auth-status">Connecting to your account…</p></section>';
  if (currentUser) return '';
  if (!supabaseClient) return `<section class="auth-card" aria-labelledby="auth-title"><p class="eyebrow">SETUP REQUIRED</p><h2 id="auth-title">Connect Supabase</h2><p class="auth-copy">${esc(authMessage)}</p></section>`;
  const isSignIn = authMode === 'sign-in';
  return `<section class="auth-card" aria-labelledby="auth-title">
    <div><p class="eyebrow">YOUR PRIVATE TRAINING LOG</p><h2 id="auth-title">${isSignIn ? 'Welcome back' : 'Create your account'}</h2><p class="auth-copy">${isSignIn ? 'Sign in to access your saved nutrition, workouts, and bodyweight history.' : 'Create an account so your training data is saved securely and available when you return.'}</p></div>
    <form id="auth-form" class="auth-form"><div class="field"><label for="auth-email">Email</label><input id="auth-email" name="email" type="email" autocomplete="email" required /></div><div class="field"><label for="auth-password">Password</label><input id="auth-password" name="password" type="password" autocomplete="${isSignIn ? 'current-password' : 'new-password'}" minlength="6" required /></div><button class="button" type="submit">${isSignIn ? 'Sign in' : 'Create account'}</button></form>
    ${authMessage ? `<p class="auth-message" role="alert">${esc(authMessage)}</p>` : ''}
    <button class="text-button auth-switch" data-auth-mode="${isSignIn ? 'sign-up' : 'sign-in'}" type="button">${isSignIn ? 'New here? Create an account' : 'Already have an account? Sign in'}</button>
  </section>`;
}

function renderShell() {
  const authShell = document.querySelector('#auth-shell');
  if (authShell) authShell.innerHTML = authMarkup();
  document.querySelector('.app-header .storage-note').textContent = currentUser ? 'Synced to your account' : 'Account required';
  document.querySelector('#sign-out').hidden = !currentUser;
  document.querySelector('.bottom-nav').hidden = !currentUser;
  document.querySelector('#app').hidden = !currentUser;
}

function foodEntriesMarkup(entries) {
  if (!entries.length) return empty('No food entries for this date.');
  const groups = ['breakfast', 'lunch', 'dinner', 'other'].map(meal => ({ meal, entries: [...entries].reverse().filter(item => (item.meal || 'other') === meal) })).filter(group => group.entries.length);
  return groups.map(group => `<section class="meal-group" aria-labelledby="meal-${group.meal}"><div class="meal-heading"><h4 id="meal-${group.meal}">${group.meal === 'other' ? 'Uncategorized' : mealLabel(group.meal)}</h4><span class="count">${group.entries.length} ${group.entries.length === 1 ? 'entry' : 'entries'}</span></div><div class="list">${group.entries.map(item => `<div class="list-item"><div><strong>${esc(item.name)}</strong><p>${esc(item.servings || 1)} × ${esc(servingLabel(item))}${macroLine(item) ? ` · ${esc(macroLine(item))}` : ''}</p></div><div class="item-actions"><button class="text-button" data-save-food="${item.id}" type="button">Save food</button><button class="text-button" data-delete="foodEntries" data-id="${item.id}" type="button" aria-label="Delete ${esc(item.name)}">Delete</button></div></div>`).join('')}</div></section>`).join('');
}

function savedFoodsMarkup() {
  const query = savedFoodQuery.trim().toLowerCase();
  const foods = state.savedFoods.filter(item => item.name.toLowerCase().includes(query));
  if (!foods.length) return empty(query ? 'No saved foods match that search.' : 'Save a food from your food log to build your reusable library.');
  return `<div class="list">${foods.map(item => `<div class="list-item saved-food-item"><div><strong>${esc(item.name)}</strong><p>${esc(servingLabel(item))}${macroLine(item) ? ` · ${esc(macroLine(item))}` : ''}</p></div><form class="saved-food-add-form" data-saved-food-form="${item.id}"><label class="sr-only" for="servings-${item.id}">Servings of ${esc(item.name)}</label><input id="servings-${item.id}" name="servings" type="number" min="0.25" step="0.25" value="1" aria-label="Number of servings" /><label class="sr-only" for="meal-${item.id}">Meal for ${esc(item.name)}</label><select id="meal-${item.id}" name="meal" aria-label="Meal">${mealOptionsMarkup()}</select><button class="text-button" type="submit">Add</button><button class="text-button" data-delete="savedFoods" data-id="${item.id}" type="button">Delete</button></form></div>`).join('')}</div>`;
}

function render() {
  renderShell();
  if (!currentUser) return;
  document.querySelectorAll('.nav-button').forEach(button => button.classList.toggle('is-active', button.dataset.view === currentView));
  document.querySelector('#app').innerHTML = currentView === 'nutrition' ? nutritionView() : currentView === 'training' ? trainingView() : bodyweightView();
}

function nutritionView() {
  const entriesForDate = foodEntriesForDate(selectedFoodDate);
  return `<section class="view" aria-labelledby="nutrition-title">
    <div class="view-intro nutrition-intro"><div><h2 id="nutrition-title">Nutrition</h2><p>Keep a simple log of what you eat.</p></div><div class="date-picker"><label for="food-filter-date">Date</label><input id="food-filter-date" type="date" value="${selectedFoodDate}" /></div></div>
    ${nutritionSummaryMarkup(entriesForDate)}
    <section class="section add-food-section" id="food-form"><div class="section-heading"><h3>Add food</h3><span class="count">For ${formatDate(selectedFoodDate)}</span></div>
      <form id="food-entry-form"><div class="form-grid"><div class="field full"><label for="food-name">Food or meal</label><input id="food-name" name="name" required placeholder="e.g. Greek yogurt" /></div><div class="field"><label for="food-serving-size">Serving size</label><input id="food-serving-size" name="servingSize" value="1 serving" placeholder="e.g. 1 cup" /></div><div class="field"><label for="food-meal">Meal</label><select id="food-meal" name="meal">${mealOptionsMarkup()}</select></div><div class="field"><label for="food-calories">Calories per serving</label><input id="food-calories" name="calories" type="number" min="0" inputmode="numeric" placeholder="0" /></div><div class="field"><label for="food-protein">Protein (g)</label><input id="food-protein" name="protein" type="number" min="0" inputmode="decimal" placeholder="0" /></div><div class="field"><label for="food-carbs">Carbs (g)</label><input id="food-carbs" name="carbs" type="number" min="0" inputmode="decimal" placeholder="0" /></div><div class="field"><label for="food-fats">Fats (g)</label><input id="food-fats" name="fats" type="number" min="0" inputmode="decimal" placeholder="0" /></div><div class="field"><label for="food-fiber">Fiber (g)</label><input id="food-fiber" name="fiber" type="number" min="0" inputmode="decimal" placeholder="0" /></div></div><div class="button-row"><button class="button" type="submit">Add food</button></div></form>
    </section>
    <section class="section"><div class="section-heading"><h3>Food log</h3><span class="count">${formatDate(selectedFoodDate)}</span></div><div id="food-entry-list">${foodEntriesMarkup(entriesForDate)}</div></section>
    <details class="section library-panel"><summary><span>Food library</span><span class="count">${state.savedFoods.length} saved</span></summary>
      <div class="library-content"><p class="helper-text">Choose servings and a meal to add a saved food to ${formatDate(selectedFoodDate)}.</p><div class="field"><label for="saved-food-search">Search saved foods</label><input id="saved-food-search" type="search" value="${esc(savedFoodQuery)}" placeholder="Search by name" autocomplete="off" /></div>
      <div id="saved-food-list">${savedFoodsMarkup()}</div></div>
    </details>
  </section>`;
}

function trainingView() {
  return `<section class="view" aria-labelledby="training-title"><div class="view-intro"><div><h2 id="training-title">Training</h2><p>Keep workouts, exercises, sets, and reps in one simple log.</p></div><button class="button" data-scroll="workout-form" type="button">Log set</button></div>
    <section class="section" id="workout-form"><div class="section-heading"><h3>Log a set</h3><span class="count">Saved to your account</span></div><form id="set-form"><div class="form-grid"><div class="field"><label for="workout-name">Workout</label><input id="workout-name" name="workout" required placeholder="e.g. Upper body" /></div><div class="field"><label for="exercise-name">Exercise</label><input id="exercise-name" name="exercise" required placeholder="e.g. Bench press" /></div><div class="field"><label for="set-date">Date</label><input id="set-date" name="date" type="date" value="${today()}" required /></div><div class="field"><label for="set-number">Set</label><input id="set-number" name="setNumber" type="number" min="1" value="1" required /></div><div class="field"><label for="reps">Reps</label><input id="reps" name="reps" type="number" min="0" required placeholder="0" /></div><div class="field"><label for="weight">Weight <span class="count">(optional)</span></label><input id="weight" name="weight" type="number" min="0" step="any" placeholder="0" /></div></div><div class="button-row"><button class="button" type="submit">Save set</button></div></form></section>
    <section class="section"><div class="section-heading"><h3>Workout overview</h3><span class="count">${state.workouts.length} workouts · ${state.exercises.length} exercises</span></div>${state.workouts.length ? `<div class="list">${[...state.workouts].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.name)}</strong><p>${formatDate(item.date)} · ${item.sets} set${item.sets === 1 ? '' : 's'}</p></div><button class="text-button" data-delete="workouts" data-id="${item.id}" type="button">Delete</button></div>`).join('')}</div>` : empty('Your workout overview will appear here after your first set.')}</section>
    <section class="section"><div class="section-heading"><h3>Sets and reps</h3><span class="count">${state.sets.length} total</span></div>${state.sets.length ? `<div class="list">${[...state.sets].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.exercise)}</strong><p>${esc(item.workout)} · Set ${item.setNumber} · ${item.reps} reps${item.weight ? ` · ${item.weight} weight` : ''}</p></div><button class="text-button" data-delete="sets" data-id="${item.id}" type="button">Delete</button></div>`).join('')}</div>` : empty('No sets recorded yet.')}</section>
  </section>`;
}

function bodyweightView() {
  const latest = state.bodyweights.at(-1);
  return `<section class="view" aria-labelledby="bodyweight-title"><div class="view-intro"><div><h2 id="bodyweight-title">Bodyweight</h2><p>Record your weight over time and keep the history on your account.</p></div><button class="button" data-scroll="bodyweight-form" type="button">Add weight</button></div>
    <div class="summary"><div class="summary-cell"><span class="summary-value">${latest ? esc(latest.weight) : '—'}</span><span class="summary-label">Latest weight</span></div><div class="summary-cell"><span class="summary-value">${state.bodyweights.length}</span><span class="summary-label">Entries</span></div><div class="summary-cell"><span class="summary-value">${latest ? formatDate(latest.date) : '—'}</span><span class="summary-label">Last recorded</span></div></div>
    <section class="section" id="bodyweight-form"><div class="section-heading"><h3>Record bodyweight</h3><span class="count">Saved to your account</span></div><form id="bodyweight-entry-form"><div class="form-grid"><div class="field"><label for="bodyweight">Weight</label><input id="bodyweight" name="weight" type="number" min="0" step="any" required placeholder="e.g. 180.5" /></div><div class="field"><label for="bodyweight-date">Date</label><input id="bodyweight-date" name="date" type="date" value="${today()}" required /></div></div><div class="button-row"><button class="button" type="submit">Save bodyweight</button></div></form></section>
    <section class="section"><div class="section-heading"><h3>Weight history</h3><span class="count">${state.bodyweights.length} total</span></div>${state.bodyweights.length ? `<div class="list">${[...state.bodyweights].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.weight)}</strong><p>${formatDate(item.date)}</p></div><button class="text-button" data-delete="bodyweights" data-id="${item.id}" type="button">Delete</button></div>`).join('')}</div>` : empty('No bodyweight entries yet.')}</section>
  </section>`;
}

document.addEventListener('click', event => {
  if (event.target.closest('[data-auth-mode]')) {
    authMode = event.target.closest('[data-auth-mode]').dataset.authMode;
    authMessage = '';
    render();
    return;
  }
  if (event.target.closest('#sign-out')) {
    supabaseClient?.auth.signOut().then(() => window.location.replace('./auth.html'));
    return;
  }
  const nav = event.target.closest('[data-view]');
  if (nav) { currentView = nav.dataset.view; render(); document.querySelector('#app').focus(); return; }
  const scrollButton = event.target.closest('[data-scroll]');
  if (scrollButton) { document.querySelector(`#${scrollButton.dataset.scroll}`).scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const deleteButton = event.target.closest('[data-delete]');
  if (deleteButton) { state[deleteButton.dataset.delete] = state[deleteButton.dataset.delete].filter(item => item.id !== deleteButton.dataset.id); saveState(); render(); return; }
  const saveFood = event.target.closest('[data-save-food]');
  if (saveFood) {
    const item = state.foodEntries.find(entry => entry.id === saveFood.dataset.saveFood);
    if (item && !state.savedFoods.some(food => food.name.toLowerCase() === item.name.toLowerCase())) {
      const servings = Number(item.servings) || 1;
      const saved = { ...item, id: uid(), servings: 1, meal: undefined, date: undefined };
      ['calories', 'protein', 'carbs', 'fats', 'fiber'].forEach(key => { saved[key] = Math.round(Number(item[key] || 0) / servings * 10) / 10; });
      state.savedFoods.push(saved);
      saveState();
      render();
    }
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'food-filter-date') { selectedFoodDate = event.target.value || today(); render(); }
});

document.addEventListener('input', event => {
  if (event.target.id === 'saved-food-search') {
    savedFoodQuery = event.target.value;
    const list = document.querySelector('#saved-food-list');
    if (list) list.innerHTML = savedFoodsMarkup();
  }
});

document.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target; const data = Object.fromEntries(new FormData(form));
  if (form.id === 'auth-form') {
    authMessage = '';
    const authRequest = authMode === 'sign-in'
      ? supabaseClient.auth.signInWithPassword({ email: data.email, password: data.password })
      : supabaseClient.auth.signUp({ email: data.email, password: data.password });
    authRequest.then(({ error }) => {
      if (error) { authMessage = error.message; render(); return; }
      if (authMode === 'sign-up') {
        authMessage = 'Account created. Check your email if confirmation is enabled, then sign in.';
        render();
      }
    }).catch(() => { authMessage = 'Could not connect to Supabase. Check your project URL and anon key.'; render(); });
    return;
  }
  if (form.id === 'food-entry-form') state.foodEntries.push({ ...data, date: selectedFoodDate, servings: 1, id: uid() });
  if (form.matches('[data-saved-food-form]')) {
    const item = state.savedFoods.find(food => food.id === form.dataset.savedFoodForm);
    const servings = Math.max(0.25, Number(data.servings) || 1);
    if (item) {
      const entry = { ...item, date: selectedFoodDate, meal: data.meal, servings, id: uid() };
      ['calories', 'protein', 'carbs', 'fats', 'fiber'].forEach(key => { entry[key] = Math.round(Number(item[key] || 0) * servings * 10) / 10; });
      state.foodEntries.push(entry);
      saveState();
      render();
    }
    return;
  }
  if (form.id === 'bodyweight-entry-form') state.bodyweights.push({ ...data, id: uid() });
  if (form.id === 'set-form') {
    const set = { ...data, id: uid() }; state.sets.push(set);
    if (!state.exercises.some(item => item.name.toLowerCase() === data.exercise.toLowerCase())) state.exercises.push({ name: data.exercise, id: uid() });
    const workout = state.workouts.find(item => item.name.toLowerCase() === data.workout.toLowerCase() && item.date === data.date);
    if (workout) workout.sets += 1; else state.workouts.push({ id: uid(), name: data.workout, date: data.date, sets: 1 });
  }
  saveState(); render();
});

async function bootstrap() {
  const config = window.SUPABASE_CONFIG || {};
  if (!window.supabase?.createClient || !config.url || config.url.includes('YOUR_PROJECT') || !config.anonKey || config.anonKey.includes('YOUR_')) {
    authReady = true;
    authMessage = 'Add your Supabase project URL and anon key to supabase-config.js to get started.';
    render();
    return;
  }
  supabaseClient = window.supabase.createClient(config.url, config.anonKey);
  supabaseClient.auth.onAuthStateChange(async (_event, session) => {
    currentUser = session?.user || null;
    if (!currentUser && authReady) {
      window.location.replace('./auth.html');
      return;
    }
    if (currentUser) {
      try { await loadUserState(currentUser); authMessage = ''; }
      catch (error) { authMessage = `Could not load your saved data: ${error.message}`; }
    } else {
      state = defaultState;
    }
    authReady = true;
    render();
  });
  const { data } = await supabaseClient.auth.getSession();
  currentUser = data.session?.user || null;
  if (!currentUser) {
    window.location.replace('./auth.html');
    return;
  }
  if (currentUser) {
    try { await loadUserState(currentUser); }
    catch (error) { authMessage = `Could not load your saved data: ${error.message}`; }
  }
  authReady = true;
  render();
}

bootstrap();
