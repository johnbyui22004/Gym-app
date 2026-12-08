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
let foodSearchQuery = '';
let foodSearchResults = [];
let foodSearchStatus = '';
let scannerStream = null;
let scannerFrame = null;
let scannerStatus = '';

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
function nutritionSummaryMarkup(entries) {
  const totals = ['calories', 'protein', 'carbs', 'fats', 'fiber'].reduce((result, key) => {
    result[key] = entries.reduce((sum, item) => sum + Number(item[key] || 0), 0);
    return result;
  }, {});
  return `<div class="nutrition-totals" id="nutrition-summary"><strong>${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</strong><span>·</span><span>${totals.calories} calories</span><span>·</span><span>${totals.protein}g protein</span><span>·</span><span>${totals.carbs}g carbs</span><span>·</span><span>${totals.fats}g fat</span><span>·</span><span>${totals.fiber}g fiber</span></div>`;
}

function nutrientValue(nutriments, servingKey, baseKey) {
  const value = nutriments?.[servingKey] ?? nutriments?.[baseKey];
  return Number.isFinite(Number(value)) ? Math.round(Number(value) * 10) / 10 : '';
}

const FOOD_API_BASE = 'https://world.openfoodfacts.net';

function foodItemFromProduct(product) {
  const nutriments = product?.nutriments || {};
  return {
    id: product?.code || product?.id || uid(),
    name: product?.product_name || product?.generic_name || '',
    brand: product?.brands || '',
    serving: product?.serving_size || 'per 100g',
    calories: nutrientValue(nutriments, 'energy-kcal_serving', 'energy-kcal_100g') || nutrientValue(nutriments, 'energy-kcal', 'energy-kcal'),
    protein: nutrientValue(nutriments, 'proteins_serving', 'proteins_100g') || nutrientValue(nutriments, 'proteins', 'proteins'),
    carbs: nutrientValue(nutriments, 'carbohydrates_serving', 'carbohydrates_100g') || nutrientValue(nutriments, 'carbohydrates', 'carbohydrates'),
    fats: nutrientValue(nutriments, 'fat_serving', 'fat_100g') || nutrientValue(nutriments, 'fat', 'fat'),
    fiber: nutrientValue(nutriments, 'fiber_serving', 'fiber_100g') || nutrientValue(nutriments, 'fiber', 'fiber')
  };
}

async function lookupFoodBarcode(barcode) {
  const normalizedBarcode = String(barcode).replace(/\D/g, '');
  if (!normalizedBarcode) throw new Error('Invalid barcode');
  const candidates = normalizedBarcode.length === 12 ? [normalizedBarcode, `0${normalizedBarcode}`] : [normalizedBarcode];
  for (const candidate of candidates) {
    const response = await fetch(`${FOOD_API_BASE}/api/v2/product/${encodeURIComponent(candidate)}.json`, { headers: { Accept: 'application/json' } });
    if (!response.ok) continue;
    const result = await response.json();
    if (Number(result.status) === 1 && result.product) return foodItemFromProduct({ ...result.product, code: result.code || candidate });
  }
  return null;
}

async function searchFoods(query) {
  const params = new URLSearchParams({ search_terms: query, search_simple: '1', action: 'process', json: '1', page_size: '8', fields: 'code,product_name,generic_name,brands,serving_size,nutriments' });
  const response = await fetch(`${FOOD_API_BASE}/cgi/search.pl?${params}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Food search failed');
  const result = await response.json();
  return (result.products || []).map(foodItemFromProduct).filter(item => item.name);
}

function foodSearchResultsMarkup() {
  if (foodSearchStatus === 'loading') return '<p class="search-status" role="status">Searching foods…</p>';
  if (foodSearchStatus === 'error') return '<p class="search-status is-error" role="alert">Food search is unavailable right now. You can still use the manual form below.</p>';
  if (foodSearchStatus === 'empty-barcode') return '<p class="search-status" role="status">This barcode is not in Open Food Facts. Use the manual form below to add it, or search by the product name.</p>';
  if (foodSearchStatus === 'empty') return '<p class="search-status" role="status">No matching foods found. Try a brand name or a broader search.</p>';
  if (!foodSearchResults.length) return '';
  return `<div class="food-results" aria-label="Food search results">${foodSearchResults.map(item => `<div class="food-result"><div class="food-result-copy"><strong>${esc(item.name)}</strong><p>${esc(item.brand || 'Open Food Facts')}${item.serving ? ` · ${esc(item.serving)}` : ''}</p><span>${esc(macroLine(item) || 'Nutrition details unavailable')}</span></div><button class="button secondary" data-add-api-food="${item.id}" type="button">Add food</button></div>`).join('')}</div>`;
}

function barcodeScannerMarkup() {
  if (!scannerStatus && !scannerStream) return '';
  return `<div class="barcode-scanner" id="barcode-scanner"><video id="barcode-video" autoplay muted playsinline aria-label="Camera preview for barcode scanning"></video><div class="scanner-controls"><p class="search-status" role="status">${esc(scannerStatus || 'Point your camera at a barcode.')}</p>${scannerStream ? '<button class="text-button" data-stop-scanner type="button">Stop camera</button>' : ''}</div></div>`;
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
  return entries.length ? `<div class="list">${[...entries].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.name)}</strong><p>${formatDate(item.date)}${macroLine(item) ? ` · ${esc(macroLine(item))}` : ''}</p></div><div class="item-actions"><button class="text-button" data-save-food="${item.id}" type="button">Save food</button><button class="text-button" data-delete="foodEntries" data-id="${item.id}" type="button" aria-label="Delete ${esc(item.name)}">Delete</button></div></div>`).join('')}</div>` : empty('No food entries for this date.');
}

function savedFoodsMarkup() {
  const query = savedFoodQuery.trim().toLowerCase();
  const foods = state.savedFoods.filter(item => item.name.toLowerCase().includes(query));
  if (!foods.length) return empty(query ? 'No saved foods match that search.' : 'Add a food below to build your reusable library.');
  return `<div class="list">${foods.map(item => `<div class="list-item"><div><strong>${esc(item.name)}</strong><p>${macroLine(item) || 'No nutrition details saved'}</p></div><div class="item-actions"><button class="text-button" data-add-saved-food="${item.id}" type="button">Add to date</button><button class="text-button" data-delete="savedFoods" data-id="${item.id}" type="button">Delete</button></div></div>`).join('')}</div>`;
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
    <section class="section food-search-section"><div class="section-heading"><h3>Find a food</h3><span class="count">Powered by Open Food Facts</span></div><form id="food-search-form"><div class="search-row"><div class="field"><label for="food-search">Search foods or barcodes</label><input id="food-search" name="query" type="search" value="${esc(foodSearchQuery)}" placeholder="e.g. banana or Cheerios" autocomplete="off" /></div><div class="search-actions"><button class="button" type="submit">Search</button><button class="button secondary" data-start-scanner type="button">Scan barcode</button></div></div></form>${barcodeScannerMarkup()}<div id="food-search-results">${foodSearchResultsMarkup()}</div></section>
    <section class="section add-food-section" id="food-form"><div class="section-heading"><h3>Add food</h3><span class="count">For ${formatDate(selectedFoodDate)}</span></div>
      <form id="food-entry-form"><div class="form-grid"><div class="field full"><label for="food-name">Food or meal</label><input id="food-name" name="name" required placeholder="e.g. Greek yogurt" /></div><div class="field"><label for="food-calories">Calories</label><input id="food-calories" name="calories" type="number" min="0" inputmode="numeric" placeholder="0" /></div><div class="field"><label for="food-protein">Protein (g)</label><input id="food-protein" name="protein" type="number" min="0" inputmode="decimal" placeholder="0" /></div><div class="field"><label for="food-carbs">Carbs (g)</label><input id="food-carbs" name="carbs" type="number" min="0" inputmode="decimal" placeholder="0" /></div><div class="field"><label for="food-fats">Fats (g)</label><input id="food-fats" name="fats" type="number" min="0" inputmode="decimal" placeholder="0" /></div><div class="field"><label for="food-fiber">Fiber (g)</label><input id="food-fiber" name="fiber" type="number" min="0" inputmode="decimal" placeholder="0" /></div></div><div class="button-row"><button class="button" type="submit">Add food</button></div></form>
    </section>
    <section class="section"><div class="section-heading"><h3>Food log</h3><span class="count">${formatDate(selectedFoodDate)}</span></div><div id="food-entry-list">${foodEntriesMarkup(entriesForDate)}</div></section>
    <details class="section library-panel"><summary><span>Food library</span><span class="count">${state.savedFoods.length} saved</span></summary>
      <div class="library-content"><p class="helper-text">Search saved foods and add one to ${formatDate(selectedFoodDate)}.</p><div class="field"><label for="saved-food-search">Search saved foods</label><input id="saved-food-search" type="search" value="${esc(savedFoodQuery)}" placeholder="Search by name" autocomplete="off" /></div>
      <form id="saved-food-form"><div class="form-grid"><div class="field full"><label for="saved-food-name">New saved food</label><input id="saved-food-name" name="name" required placeholder="e.g. Chicken breast" /></div><div class="field"><label for="saved-food-calories">Calories</label><input id="saved-food-calories" name="calories" type="number" min="0" placeholder="0" /></div><div class="field"><label for="saved-food-protein">Protein (g)</label><input id="saved-food-protein" name="protein" type="number" min="0" placeholder="0" /></div><div class="field"><label for="saved-food-carbs">Carbs (g)</label><input id="saved-food-carbs" name="carbs" type="number" min="0" placeholder="0" /></div><div class="field"><label for="saved-food-fats">Fats (g)</label><input id="saved-food-fats" name="fats" type="number" min="0" placeholder="0" /></div><div class="field"><label for="saved-food-fiber">Fiber (g)</label><input id="saved-food-fiber" name="fiber" type="number" min="0" placeholder="0" /></div></div><div class="button-row"><button class="button secondary" type="submit">Add to library</button></div></form>
      <div id="saved-food-list">${savedFoodsMarkup()}</div></div>
    </details>
  </section>`;
}

function trainingView() {
  return `<section class="view" aria-labelledby="training-title"><div class="view-intro"><div><h2 id="training-title">Training</h2><p>Keep workouts, exercises, sets, and reps in one simple log.</p></div><button class="button" data-scroll="workout-form" type="button">Log set</button></div>
    <section class="section" id="workout-form"><div class="section-heading"><h3>Log a set</h3><span class="count">Saved locally</span></div><form id="set-form"><div class="form-grid"><div class="field"><label for="workout-name">Workout</label><input id="workout-name" name="workout" required placeholder="e.g. Upper body" /></div><div class="field"><label for="exercise-name">Exercise</label><input id="exercise-name" name="exercise" required placeholder="e.g. Bench press" /></div><div class="field"><label for="set-date">Date</label><input id="set-date" name="date" type="date" value="${today()}" required /></div><div class="field"><label for="set-number">Set</label><input id="set-number" name="setNumber" type="number" min="1" value="1" required /></div><div class="field"><label for="reps">Reps</label><input id="reps" name="reps" type="number" min="0" required placeholder="0" /></div><div class="field"><label for="weight">Weight <span class="count">(optional)</span></label><input id="weight" name="weight" type="number" min="0" step="any" placeholder="0" /></div></div><div class="button-row"><button class="button" type="submit">Save set</button></div></form></section>
    <section class="section"><div class="section-heading"><h3>Workout overview</h3><span class="count">${state.workouts.length} workouts · ${state.exercises.length} exercises</span></div>${state.workouts.length ? `<div class="list">${[...state.workouts].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.name)}</strong><p>${formatDate(item.date)} · ${item.sets} set${item.sets === 1 ? '' : 's'}</p></div><button class="text-button" data-delete="workouts" data-id="${item.id}" type="button">Delete</button></div>`).join('')}</div>` : empty('Your workout overview will appear here after your first set.')}</section>
    <section class="section"><div class="section-heading"><h3>Sets and reps</h3><span class="count">${state.sets.length} total</span></div>${state.sets.length ? `<div class="list">${[...state.sets].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.exercise)}</strong><p>${esc(item.workout)} · Set ${item.setNumber} · ${item.reps} reps${item.weight ? ` · ${item.weight} weight` : ''}</p></div><button class="text-button" data-delete="sets" data-id="${item.id}" type="button">Delete</button></div>`).join('')}</div>` : empty('No sets recorded yet.')}</section>
  </section>`;
}

function bodyweightView() {
  const latest = state.bodyweights.at(-1);
  return `<section class="view" aria-labelledby="bodyweight-title"><div class="view-intro"><div><h2 id="bodyweight-title">Bodyweight</h2><p>Record your weight over time and keep the history on this device.</p></div><button class="button" data-scroll="bodyweight-form" type="button">Add weight</button></div>
    <div class="summary"><div class="summary-cell"><span class="summary-value">${latest ? esc(latest.weight) : '—'}</span><span class="summary-label">Latest weight</span></div><div class="summary-cell"><span class="summary-value">${state.bodyweights.length}</span><span class="summary-label">Entries</span></div><div class="summary-cell"><span class="summary-value">${latest ? formatDate(latest.date) : '—'}</span><span class="summary-label">Last recorded</span></div></div>
    <section class="section" id="bodyweight-form"><div class="section-heading"><h3>Record bodyweight</h3><span class="count">Saved locally</span></div><form id="bodyweight-entry-form"><div class="form-grid"><div class="field"><label for="bodyweight">Weight</label><input id="bodyweight" name="weight" type="number" min="0" step="any" required placeholder="e.g. 180.5" /></div><div class="field"><label for="bodyweight-date">Date</label><input id="bodyweight-date" name="date" type="date" value="${today()}" required /></div></div><div class="button-row"><button class="button" type="submit">Save bodyweight</button></div></form></section>
    <section class="section"><div class="section-heading"><h3>Weight history</h3><span class="count">${state.bodyweights.length} total</span></div>${state.bodyweights.length ? `<div class="list">${[...state.bodyweights].reverse().map(item => `<div class="list-item"><div><strong>${esc(item.weight)}</strong><p>${formatDate(item.date)}</p></div><button class="text-button" data-delete="bodyweights" data-id="${item.id}" type="button">Delete</button></div>`).join('')}</div>` : empty('No bodyweight entries yet.')}</section>
  </section>`;
}

function stopBarcodeScanner() {
  if (scannerFrame) cancelAnimationFrame(scannerFrame);
  scannerFrame = null;
  if (scannerStream) scannerStream.getTracks().forEach(track => track.stop());
  scannerStream = null;
}

async function startBarcodeScanner() {
  if (!('BarcodeDetector' in window)) {
    scannerStatus = 'Barcode scanning is not supported in this browser. Type the barcode into the search field instead.';
    render();
    return;
  }
  scannerStatus = 'Starting camera…';
  render();
  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    const video = document.querySelector('#barcode-video');
    if (!video) return;
    video.srcObject = scannerStream;
    await video.play();
    scannerStatus = 'Point your camera at a barcode.';
    render();
    const activeVideo = document.querySelector('#barcode-video');
    activeVideo.srcObject = scannerStream;
    const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
    const scan = async () => {
      if (!scannerStream || !activeVideo) return;
      try {
        const codes = await detector.detect(activeVideo);
        if (codes.length && codes[0].rawValue) {
          const barcode = codes[0].rawValue;
          stopBarcodeScanner();
          foodSearchQuery = barcode;
          foodSearchResults = [];
          foodSearchStatus = 'loading';
          scannerStatus = '';
          render();
          lookupFoodBarcode(barcode)
            .then(item => {
              foodSearchResults = item ? [item] : [];
              foodSearchStatus = item ? '' : 'empty-barcode';
              render();
            })
            .catch(() => {
              foodSearchResults = [];
              foodSearchStatus = 'error';
              render();
            });
          return;
        }
      } catch { /* keep scanning while the camera is active */ }
      scannerFrame = requestAnimationFrame(scan);
    };
    scannerFrame = requestAnimationFrame(scan);
  } catch {
    stopBarcodeScanner();
    scannerStatus = 'Camera access was blocked. Allow camera access in your browser, or type the barcode into the search field.';
    render();
  }
}

document.addEventListener('click', event => {
  if (event.target.closest('[data-auth-mode]')) {
    authMode = event.target.closest('[data-auth-mode]').dataset.authMode;
    authMessage = '';
    render();
    return;
  }
  if (event.target.closest('#sign-out')) {
    supabaseClient?.auth.signOut();
    return;
  }
  const nav = event.target.closest('[data-view]');
  if (nav) { stopBarcodeScanner(); scannerStatus = ''; currentView = nav.dataset.view; render(); document.querySelector('#app').focus(); return; }
  if (event.target.closest('[data-start-scanner]')) { startBarcodeScanner(); return; }
  if (event.target.closest('[data-stop-scanner]')) { stopBarcodeScanner(); scannerStatus = ''; render(); return; }
  const scrollButton = event.target.closest('[data-scroll]');
  if (scrollButton) { document.querySelector(`#${scrollButton.dataset.scroll}`).scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const deleteButton = event.target.closest('[data-delete]');
  if (deleteButton) { state[deleteButton.dataset.delete] = state[deleteButton.dataset.delete].filter(item => item.id !== deleteButton.dataset.id); saveState(); render(); return; }
  const saveFood = event.target.closest('[data-save-food]');
  if (saveFood) { const item = state.foodEntries.find(entry => entry.id === saveFood.dataset.saveFood); if (item && !state.savedFoods.some(food => food.name.toLowerCase() === item.name.toLowerCase())) state.savedFoods.push({ ...item, id: uid() }); saveState(); render(); }
  const addSavedFood = event.target.closest('[data-add-saved-food]');
  if (addSavedFood) { const item = state.savedFoods.find(food => food.id === addSavedFood.dataset.addSavedFood); if (item) state.foodEntries.push({ ...item, date: selectedFoodDate, id: uid() }); saveState(); render(); }
  const addApiFood = event.target.closest('[data-add-api-food]');
  if (addApiFood) {
    const item = foodSearchResults.find(food => food.id === addApiFood.dataset.addApiFood);
    if (item) {
      const entry = { ...item, date: selectedFoodDate, id: uid() };
      delete entry.brand; delete entry.serving;
      state.foodEntries.push(entry);
      if (!state.savedFoods.some(food => food.name.toLowerCase() === item.name.toLowerCase())) state.savedFoods.push({ ...entry, id: uid() });
      saveState();
      foodSearchStatus = `${item.name} added to ${formatDate(selectedFoodDate)}.`;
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
  if (form.id === 'food-search-form') {
    foodSearchQuery = data.query.trim();
    foodSearchResults = [];
    foodSearchStatus = foodSearchQuery ? 'loading' : '';
    render();
    if (!foodSearchQuery) return;
    const searchRequest = /^\d{8,14}$/.test(foodSearchQuery) ? lookupFoodBarcode(foodSearchQuery).then(item => item ? [item] : []) : searchFoods(foodSearchQuery);
    searchRequest
      .then(results => {
        foodSearchResults = results;
        foodSearchStatus = foodSearchResults.length ? '' : (/^\d{8,14}$/.test(foodSearchQuery) ? 'empty-barcode' : 'empty');
        render();
      })
      .catch(() => { foodSearchResults = []; foodSearchStatus = 'error'; render(); });
    return;
  }
  if (form.id === 'food-entry-form') state.foodEntries.push({ ...data, id: uid() });
  if (form.id === 'saved-food-form') {
    const duplicate = state.savedFoods.some(item => item.name.toLowerCase() === data.name.trim().toLowerCase());
    if (!duplicate) state.savedFoods.push({ ...data, name: data.name.trim(), id: uid() });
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
  if (currentUser) {
    try { await loadUserState(currentUser); }
    catch (error) { authMessage = `Could not load your saved data: ${error.message}`; }
  }
  authReady = true;
  render();
}

bootstrap();
