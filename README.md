# Gym

A personal calorie, macro and training-day app. It's an installable web app (PWA) built for iPhone.

**Live:** https://noobcoder1209.github.io/gym-app/

## Install on iPhone

1. Open the link above in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch it from the home screen icon. Allow camera access the first time you scan a barcode.
   - iOS may ask for camera access again after the app has been closed for a while. That's normal for home-screen web apps.

Data is stored on the phone first, so the app works offline. Settings has a backup export, and **Settings → Account** turns on sync between devices.

## Development

```sh
npm install
npm run dev        # http://localhost:5173/gym-app/
npm test           # unit and component tests (Vitest)
npm run typecheck
npm run lint
npm run build      # outputs dist/
npm run preview    # serve the production build at http://localhost:4173/gym-app/
```

Every push to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`. Pull requests run `.github/workflows/ci.yml`.

## Sync (Supabase)

Sign in once per device with your email and password; foods, meals, day types and days then
sync in the background through a free Supabase project. Without a project the app works exactly the
same, just on one device, and Settings says "Sync isn't set up in this build."

- One-time setup of the project, email templates and GitHub variables: [`supabase/README.md`](supabase/README.md)
- Schema and access rules: [`supabase/migrations/0001_records.sql`](supabase/migrations/0001_records.sql)
- Local development with sync: copy `.env.example` to `.env.local` and fill in the two values.
- Forgot the password: it is reset with one SQL statement in the Supabase dashboard, see "Forgot the password?" in [`supabase/README.md`](supabase/README.md).
- `.github/workflows/keepalive.yml` pings the project weekly so the free plan doesn't pause it.

## Docs

- Design: `docs/superpowers/specs/2026-12-29-gym-app-design.md`
- Plan 1: `docs/superpowers/plans/2026-12-29-plan-1-nutrition-core.md`
- Plan 2: `docs/superpowers/plans/2026-12-30-plan-2-supabase-sync.md`
- Mockups of the chosen look: `docs/superpowers/mockups/`
