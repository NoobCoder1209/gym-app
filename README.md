# Gym

A personal calorie, macro and training-day app. It's an installable web app (PWA) built for iPhone.

**Live:** https://noobcoder1209.github.io/gym-app/

## Install on iPhone

1. Open the link above in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch it from the home screen icon. Allow camera access the first time you scan a barcode.
   - iOS may ask for camera access again after the app has been closed for a while. That's normal for home-screen web apps.

Data is stored on the phone. Until cloud sync arrives (Plan 2), use **Settings → Export** now and then as a backup.

## Development

```sh
npm install
npm run dev        # http://localhost:5173/gym-app/
npm test           # unit and component tests (Vitest)
npm run typecheck
npm run lint
npm run build      # outputs dist/
npm run preview    # serve the production build
```

Every push to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`. Pull requests run `.github/workflows/ci.yml`.

## Docs

- Design: `docs/superpowers/specs/2026-12-29-gym-app-design.md`
- Plan 1: `docs/superpowers/plans/2026-12-29-plan-1-nutrition-core.md`
- Mockups of the chosen look: `docs/superpowers/mockups/`
