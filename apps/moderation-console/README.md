# apps/moderation-console

The staff console (Phase 8, ADR 0021): a `/review` area where the hired team
classifies media, and an `/admin` area where admins judge people. One Vite +
React DOM SPA, RTL Hebrew, desktop-first (1440x900, usable down to 1280).

- Run: `pnpm console` from the repo root. Needs `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY` and `VITE_REVIEW_MEDIA_URL` (the pipeline worker
  that serves `/review/media?ticket=`) in `apps/moderation-console/.env.local`.
- Dev fixtures (no backend): `?fixture=login|mfa|mfaEnroll|deactivated|reviewer|admin|adminInReview`,
  e.g. `http://localhost:5180/admin/cases?fixture=reviewer` shows "no access".
  Review lab screens use their lab name: `/review?fixture=rQueue|rQueueEmpty|rLoading|rAsAdmin`,
  `/review/task/t4?fixture=rTask|rTaskRevealed|rTaskGraphic|rTaskMulti|rProhibited|rSkip|rFeedback|rLockExpired|rError`,
  `/review/history?fixture=rHistory`, `/admin/enter-review?fixture=aEnterReview`. Fixture media is
  the lab's abstract placeholder, never a photo.
- Styles: `src/theme/console.css` is the locked lab's CSS
  (`docs/design/phase-8-admin/admin-lab.html`). `src/theme/tokens.css` is
  generated from `@safeplace/design-tokens` by `pnpm tokens`; a test fails
  when it is stale.
- Copy: `src/copy/*.ts` (ADR 0007). No Hebrew literals in components.
- Data: screens use the interfaces in `src/api/`. Staff reach data only
  through `console.*` RPCs, which re-check role, active and aal2 in SQL; the
  route guards here are defence in depth.
