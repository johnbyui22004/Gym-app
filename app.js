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
let selectedTrainingDate = today();
let exerciseQuery = '';
let selectedTrainingExercise = '';
let exerciseSearchOpen = false;
let draftSets = [{ weight: '', reps: '' }];

const exerciseCatalog = [
  'Barbell Bench Press', 'Incline Barbell Bench Press', 'Decline Barbell Bench Press', 'Dumbbell Bench Press', 'Incline Dumbbell Press', 'Decline Dumbbell Press', 'Dumbbell Fly', 'Incline Dumbbell Fly', 'Cable Chest Fly', 'Low-to-High Cable Fly', 'High-to-Low Cable Fly', 'Pec Deck Fly', 'Chest Press Machine', 'Incline Chest Press Machine', 'Smith Machine Bench Press', 'Push-Ups', 'Wide-Grip Push-Ups', 'Weighted Push-Ups', 'Chest Dips',
  'Pull-Ups', 'Chin-Ups', 'Lat Pulldown', 'Close-Grip Lat Pulldown', 'Wide-Grip Lat Pulldown', 'Neutral-Grip Lat Pulldown', 'Seated Cable Row', 'Close-Grip Cable Row', 'Wide-Grip Cable Row', 'Barbell Bent-Over Row', 'Underhand Barbell Row', 'Pendlay Row', 'Single-Arm Dumbbell Row', 'Chest-Supported Row', 'T-Bar Row', 'Machine Row', 'Smith Machine Row', 'Straight-Arm Pulldown', 'Dumbbell Pullover', 'Cable Pullover', 'Inverted Row', 'Rack Pulls',
  'Seated Dumbbell Shoulder Press', 'Standing Dumbbell Shoulder Press', 'Barbell Overhead Press', 'Arnold Press', 'Machine Shoulder Press', 'Smith Machine Shoulder Press', 'Dumbbell Lateral Raise', 'Cable Lateral Raise', 'Machine Lateral Raise', 'Leaning Cable Lateral Raise', 'Front Dumbbell Raise', 'Front Plate Raise', 'Cable Front Raise', 'Reverse Dumbbell Fly', 'Reverse Pec Deck', 'Cable Rear Delt Fly', 'Face Pulls', 'Upright Rows', 'Cuban Press',
  'Standing Dumbbell Curl', 'Alternating Dumbbell Curl', 'Seated Dumbbell Curl', 'Incline Dumbbell Curl', 'Hammer Curl', 'Cross-Body Hammer Curl', 'Concentration Curl', 'Preacher Curl', 'EZ-Bar Curl', 'Straight Bar Curl', 'Cable Bicep Curl', 'Single-Arm Cable Curl', 'Bayesian Cable Curl', 'Rope Hammer Curl', 'Spider Curl', 'Machine Bicep Curl', 'Reverse Curl', 'Zottman Curl', 'Drag Curl',
  'Rope Tricep Pushdown', 'Straight-Bar Tricep Pushdown', 'V-Bar Pushdown', 'Reverse-Grip Pushdown', 'Single-Arm Cable Pushdown', 'Overhead Cable Tricep Extension', 'Overhead Dumbbell Extension', 'Single-Arm Overhead Extension', 'EZ-Bar Skull Crushers', 'Dumbbell Skull Crushers', 'Close-Grip Bench Press', 'Tricep Dips', 'Bench Dips', 'Diamond Push-Ups', 'Machine Tricep Extension', 'JM Press',
  'Barbell Back Squat', 'Front Squat', 'Goblet Squat', 'Smith Machine Squat', 'Hack Squat', 'Leg Press', 'Single-Leg Leg Press', 'Leg Extension', 'Bulgarian Split Squat', 'Walking Lunges', 'Reverse Lunges', 'Forward Lunges', 'Step-Ups', 'Sissy Squat', 'Pendulum Squat', 'Belt Squat', 'Box Squat',
  'Romanian Deadlift', 'Conventional Deadlift', 'Sumo Deadlift', 'Stiff-Leg Deadlift', 'Seated Leg Curl', 'Lying Leg Curl', 'Standing Leg Curl', 'Nordic Hamstring Curl', 'Glute Bridge', 'Barbell Hip Thrust', 'Machine Hip Thrust', 'Cable Kickback', 'Glute Kickback Machine', 'Cable Pull-Through', 'Good Mornings', 'Back Extensions', 'Single-Leg Romanian Deadlift', 'Glute Ham Raise',
  'Standing Calf Raise', 'Seated Calf Raise', 'Leg Press Calf Raise', 'Single-Leg Calf Raise', 'Smith Machine Calf Raise', 'Donkey Calf Raise', 'Bodyweight Calf Raise',
  'Crunches', 'Reverse Crunches', 'Cable Crunches', 'Machine Crunches', 'Decline Sit-Ups', 'Hanging Leg Raises', 'Hanging Knee Raises', "Captain's Chair Leg Raises", 'Lying Leg Raises', 'Ab Wheel Rollouts', 'Planks', 'Side Planks', 'Russian Twists', 'Bicycle Crunches', 'Flutter Kicks', 'V-Ups', 'Weighted Sit-Ups', 'Pallof Press', 'Dead Bugs', 'Mountain Climbers', 'Woodchoppers',
  'Wrist Curls', 'Reverse Wrist Curls', 'Dumbbell Wrist Curls', 'Behind-the-Back Wrist Curls', 'Reverse Barbell Curls', "Farmer's Walk", 'Dead Hangs', 'Plate Pinches', 'Grippers', 'Wrist Roller', 'Finger Curls',
  'Dumbbell Shrugs', 'Barbell Shrugs', 'Smith Machine Shrugs', 'Machine Shrugs', 'Cable Shrugs', 'Neck Flexion', 'Neck Extension', 'Neck Lateral Flexion',
  'Treadmill Walking', 'Treadmill Running', 'Incline Treadmill Walking', 'Outdoor Running', 'StairMaster', 'Elliptical', 'Stationary Bike', 'Recumbent Bike', 'Rowing Machine', 'SkiErg', 'Jump Rope', 'Battle Ropes', 'Sled Push', 'Sled Pull', 'Box Jumps', 'Burpees', 'Jumping Jacks'
];

function allExercises() {
  return [...new Set([...exerciseCatalog, ...state.exercises.map(item => item.name)])].sort((a, b) => a.localeCompare(b));
}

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
  const daySets = state.sets.filter(item => item.date === selectedTrainingDate);
  const grouped = daySets.reduce((groups, item) => { (groups[item.exercise] ||= []).push(item); return groups; }, {});
  const matches = allExercises().filter(name => name.toLowerCase().includes(exerciseQuery.trim().toLowerCase()));
  const exerciseResults = exerciseSearchOpen && exerciseQuery.trim()
    ? matches.map(name => `<button class="exercise-option${selectedTrainingExercise === name ? ' is-selected' : ''}" data-exercise-select="${esc(name)}" type="button" role="option" aria-selected="${selectedTrainingExercise === name}">${esc(name)}</button>`).join('')
    : '';
  return `<section class="view" aria-labelledby="training-title">
    <div class="view-intro training-intro"><div><p class="eyebrow">TRAINING DAY</p><h2 id="training-title">Training</h2><p>Build your session one exercise at a time. Everything you add is saved to the selected date.</p></div><div class="date-picker training-date"><label for="training-filter-date">Date</label><input id="training-filter-date" type="date" value="${selectedTrainingDate}" /></div></div>
    <div class="training-day-banner"><div><span class="count">LOGGING FOR</span><strong>${formatDate(selectedTrainingDate)}</strong></div><span class="training-day-count">${daySets.length} ${daySets.length === 1 ? 'set' : 'sets'} logged</span></div>
    <section class="section add-training-section" id="workout-form"><div class="section-heading"><div><h3>Add exercise</h3><p class="section-subtitle">Choose an exercise, then record each set separately.</p></div><span class="count">${allExercises().length} exercises</span></div>
      <form id="set-form"><div class="field exercise-picker"><label for="exercise-search">Exercise</label><input id="exercise-search" name="exercise" value="${esc(exerciseQuery || selectedTrainingExercise)}" autocomplete="off" required placeholder="Search exercises…" aria-controls="exercise-results" aria-autocomplete="list" /><div id="exercise-results" class="exercise-results" role="listbox">${exerciseResults}</div></div>
        <div class="sets-heading"><span>Sets</span><span>Weight (lbs)</span><span>Reps</span><span></span></div>
        <div id="draft-sets">${draftSets.map((set, index) => `<div class="set-row"><span class="set-label">Set ${index + 1}</span><input data-set-field="weight" data-set-index="${index}" type="number" min="0" step="any" value="${esc(set.weight)}" placeholder="0" aria-label="Weight for set ${index + 1}" /><input data-set-field="reps" data-set-index="${index}" type="number" min="0" value="${esc(set.reps)}" placeholder="0" required aria-label="Reps for set ${index + 1}" />${draftSets.length > 1 ? `<button class="remove-set" data-remove-set="${index}" type="button" aria-label="Remove set ${index + 1}">×</button>` : '<span class="remove-set-spacer" aria-hidden="true"></span>'}</div>`).join('')}</div>
        <div class="button-row set-actions"><button class="button secondary" data-add-set type="button">+ Add set</button><button class="button" type="submit">Save exercise</button></div>
      </form>
    </section>
    <section class="section"><div class="section-heading"><div><h3>${formatDate(selectedTrainingDate)}</h3><p class="section-subtitle">Exercises logged for this day</p></div><span class="count">${Object.keys(grouped).length} ${Object.keys(grouped).length === 1 ? 'exercise' : 'exercises'}</span></div>${Object.keys(grouped).length ? `<div class="training-log">${Object.entries(grouped).map(([exercise, sets]) => `<article class="exercise-log"><div class="exercise-log-header"><div><strong>${esc(exercise)}</strong><p>${sets.length} ${sets.length === 1 ? 'set' : 'sets'}</p></div><button class="text-button" data-delete-exercise="${esc(exercise)}" type="button">Delete exercise</button></div><div class="set-table"><div class="set-table-head"><span>Set</span><span>Weight</span><span>Reps</span><span></span></div>${sets.sort((a, b) => Number(a.setNumber) - Number(b.setNumber)).map((item, index) => `<div class="set-table-row"><span>${index + 1}</span><span>${item.weight ? `${esc(item.weight)} lbs` : 'Bodyweight'}</span><strong>${esc(item.reps)}</strong><button class="text-button" data-delete="sets" data-id="${item.id}" type="button" aria-label="Delete set ${index + 1} of ${esc(exercise)}">Delete</button></div>`).join('')}</div></article>`).join('')}</div>` : empty('No exercises logged for this date yet. Start by choosing an exercise above.')}</section>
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
  const clickedOutsideExercisePicker = exerciseSearchOpen && !event.target.closest('.exercise-picker');
  if (clickedOutsideExercisePicker) exerciseSearchOpen = false;
  if (event.target.id === 'exercise-search' && exerciseQuery.trim() && !exerciseSearchOpen) {
    exerciseSearchOpen = true;
    render();
    document.querySelector('#exercise-search')?.focus();
    return;
  }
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
  const exerciseOption = event.target.closest('[data-exercise-select]');
  if (exerciseOption) { selectedTrainingExercise = exerciseOption.dataset.exerciseSelect; exerciseQuery = selectedTrainingExercise; exerciseSearchOpen = false; render(); document.querySelector('#exercise-search')?.focus(); return; }
  if (event.target.closest('[data-add-set]')) { draftSets.push({ weight: '', reps: '' }); render(); document.querySelector(`[data-set-field="reps"][data-set-index="${draftSets.length - 1}"]`)?.focus(); return; }
  const removeSet = event.target.closest('[data-remove-set]');
  if (removeSet) { draftSets.splice(Number(removeSet.dataset.removeSet), 1); render(); return; }
  const deleteExercise = event.target.closest('[data-delete-exercise]');
  if (deleteExercise) { state.sets = state.sets.filter(item => !(item.date === selectedTrainingDate && item.exercise === deleteExercise.dataset.deleteExercise)); saveState(); render(); return; }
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
  if (clickedOutsideExercisePicker) render();
});

document.addEventListener('keydown', event => {
  if (event.target.id !== 'exercise-search' || event.key !== 'Enter') return;
  event.preventDefault();
  const match = allExercises().find(name => name.toLowerCase() === exerciseQuery.trim().toLowerCase())
    || allExercises().find(name => name.toLowerCase().includes(exerciseQuery.trim().toLowerCase()));
  if (match) { selectedTrainingExercise = match; exerciseQuery = match; }
  exerciseSearchOpen = false;
  render();
});

document.addEventListener('change', event => {
  if (event.target.id === 'food-filter-date') { selectedFoodDate = event.target.value || today(); render(); }
  if (event.target.id === 'training-filter-date') { selectedTrainingDate = event.target.value || today(); selectedTrainingExercise = ''; exerciseQuery = ''; exerciseSearchOpen = false; draftSets = [{ weight: '', reps: '' }]; render(); }
});

document.addEventListener('input', event => {
  if (event.target.id === 'saved-food-search') {
    savedFoodQuery = event.target.value;
    const list = document.querySelector('#saved-food-list');
    if (list) list.innerHTML = savedFoodsMarkup();
  }
  if (event.target.id === 'exercise-search') {
    exerciseQuery = event.target.value;
    exerciseSearchOpen = Boolean(exerciseQuery.trim());
    selectedTrainingExercise = allExercises().find(name => name.toLowerCase() === exerciseQuery.trim().toLowerCase()) || '';
    const results = document.querySelector('#exercise-results');
    if (results) {
      const matches = allExercises().filter(name => name.toLowerCase().includes(exerciseQuery.trim().toLowerCase()));
      results.innerHTML = matches.map(name => `<button class="exercise-option${selectedTrainingExercise === name ? ' is-selected' : ''}" data-exercise-select="${esc(name)}" type="button" role="option" aria-selected="${selectedTrainingExercise === name}">${esc(name)}</button>`).join('');
    }
  }
  const setField = event.target.closest('[data-set-field]');
  if (setField) draftSets[Number(setField.dataset.setIndex)][setField.dataset.setField] = setField.value;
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
    const exercise = selectedTrainingExercise || data.exercise.trim();
    if (!exercise) return;
    const validSets = draftSets.filter(set => set.reps !== '').map((set, index) => ({ ...set, exercise, date: selectedTrainingDate, setNumber: index + 1, id: uid() }));
    state.sets.push(...validSets);
    if (!state.exercises.some(item => item.name.toLowerCase() === exercise.toLowerCase())) state.exercises.push({ name: exercise, id: uid() });
    const workout = state.workouts.find(item => item.name.toLowerCase() === 'training' && item.date === selectedTrainingDate);
    if (workout) workout.sets += validSets.length; else state.workouts.push({ id: uid(), name: 'Training', date: selectedTrainingDate, sets: validSets.length });
    selectedTrainingExercise = '';
    exerciseQuery = '';
    exerciseSearchOpen = false;
    draftSets = [{ weight: '', reps: '' }];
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
