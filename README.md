# Training Log

A minimal fitness tracker with three sections:

- Nutrition: search Open Food Facts for foods, add nutrition in one click, plus manual entries and saved foods
- Training: workouts, exercises, sets, and reps
- Bodyweight: weight history

Food search uses the public Open Food Facts API and needs an internet connection. If search is unavailable or a food is missing, the manual form remains available. All logged data is stored in the browser's local storage under `training-log-v1`. Open `index.html` directly, or serve the folder with any static web server.
