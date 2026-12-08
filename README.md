# Training Log

A minimal fitness tracker with three sections:

- Nutrition: search Open Food Facts for foods, add nutrition in one click, plus manual entries and saved foods
- Training: workouts, exercises, sets, and reps
- Bodyweight: weight history

Food search uses the public Open Food Facts API and needs an internet connection. Barcode scanning uses the device camera and works on HTTPS sites (including a hosted site) or localhost; browsers will block camera access on ordinary HTTP pages. If camera access is unavailable, type the barcode or food name instead. If search is unavailable or a food is missing, the manual form remains available.

## Supabase setup

The app saves each user's complete training log to Supabase.

1. Create a Supabase project.
2. Run `supabase-schema.sql` in the Supabase SQL Editor.
3. Copy the project URL and anon key into `supabase-config.js`.
4. In Supabase Authentication settings, choose whether email confirmation is required.
5. Serve this folder from a local web server or deploy it as a static site.

Only the logged-in user's row is accessible because the schema enables Row Level Security. The browser uses the public anon key; never add a service-role key to `supabase-config.js`.

Authentication is handled on the separate `auth.html` page. The main app redirects unauthenticated visitors there automatically.
