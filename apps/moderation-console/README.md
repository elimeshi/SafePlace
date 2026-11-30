# apps/moderation-console

The staff console (Phase 8, ADR 0021). It has two areas:
- `/review`, where the hired team classifies media;
- `/admin`, where admins judge people.

It is one Vite + React DOM SPA, RTL Hebrew, desktop-first (1440x900, usable down
to 1280).

How staff access works (role, aal2, audit, what each role may see) is in
`docs/architecture/visibility-model.md` §4b. The review and case workflow is in
`docs/architecture/moderation-pipeline.md` §4–7a.

## Run

```bash
pnpm console          # from the repo root; Vite on http://localhost:5180
```

Put these in `apps/moderation-console/.env.local`:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | the Supabase API URL (local: `supabase status`) |
| `VITE_SUPABASE_ANON_KEY` | the anon key |
| `VITE_REVIEW_MEDIA_URL` | base URL of the moderation-pipeline deployment that serves `GET /review/media?ticket=` and `POST /staff/invite` (no trailing path) |

The media proxy is the pipeline's fetch handler (`createHandlerFromEnv` in
`services/moderation-pipeline/src/handler.ts`). The local `pnpm dev` there only
drains the queue once, so locally images load only against a deployed handler,
or with fixtures.

## Dev fixtures (no backend)

In dev builds, `?fixture=<name>` swaps the session, review and admin APIs for
fakes. Fixture media is the
lab's abstract placeholder, never a photo.

- **Session:** `login`, `mfa`, `mfaEnroll`, `deactivated`, `reviewer`, `admin`,
  `adminInReview`. For example, `http://localhost:5180/admin/cases?fixture=reviewer`
  shows "no access".
- **Review screens** use their lab names:
  - `/review?fixture=rQueue|rQueueEmpty|rLoading|rAsAdmin`;
  - `/review/task/t4?fixture=rTask|rTaskRevealed|rTaskGraphic|rTaskMulti|rProhibited|rSkip|rFeedback|rLockExpired|rError`;
  - `/review/history?fixture=rHistory`;
  - `/admin/enter-review?fixture=aEnterReview`.
- **Admin screens** also use their lab names and run as the lab's senior admin.
  Admin fixtures carry no media, only chips.
  - `/admin/cases?fixture=aCases|aCasesEmpty|aLoading|aError`;
  - `/admin/cases/<id>?fixture=aCaseReport|aCaseMessage|aExpandReason|aCaseProhibited|aCaseAppeal|aCaseAppealBan|aCaseAppealRestored|aPenalty|aBanConfirm|aMinors`;
  - `/admin/users/<id>?fixture=aUser`;
  - `/admin/audit?fixture=aAudit|aAuditEntry`;
  - `/admin/settings?fixture=aSettings|aSettingConfirm`, and `aSettingsRead`
    (not a lab screen: a plain admin's read-only view);
  - `/admin/staff?fixture=aStaff|aInvite`.

## Structure

- `src/App.tsx`: the routes and the role guard. A reviewer on `/admin/*` gets
  "no access", and the server refuses anyway.
  - `/admin` redirects to the cases in 8a.
  - 8b: `/admin/settings` and `/admin/staff` are built. Admins read both (staff
    emails come masked, as the lab shows them); senior admins edit, invite,
    change roles, deactivate and reactivate, each change with a reason.
- `src/api/`: the typed wrappers over `supabase.schema('console').rpc(...)`.
  There is one interface per area: `session.ts`, `review.ts`, `admin.ts`, and
  `settings.ts` (settings, SLA pauses, staff, and the invite call to the pipeline). Screens
  use only these interfaces.
  - There is no separate `@safeplace/console-client` package (Task 10 decision):
    the mobile app never imports this app, so staff calls never reach the phone
    bundle.
  - Staff reach data only through `console.*` RPCs, which re-check role, active
    and aal2 in SQL. The route guards here are defence in depth.
- `src/auth/`: the sign-in state machine (password → TOTP enroll or verify →
  aal2), probed through `console.me()`.
- `src/pages/`:
  - the auth screens;
  - the review area (queue, task, history, enter-review);
  - the admin area (`pages/admin/`): cases list, case view with the penalty, ban
    confirm, minors and appeal dialogs, user page and search, and the audit log.
- `src/components/`: Button, Field, Dialog, Table, Tabs, Pill, LevelPicker,
  MediaFrame, Shell, Empty, Icon.
- `src/copy/*.ts`: all copy (ADR 0007). No Hebrew literals in components.
- `src/theme/`:
  - `console.css` is the locked lab's CSS
    (`docs/design/phase-8-admin/admin-lab.html`);
  - `tokens.css` is generated from `@safeplace/design-tokens` by
    `pnpm --filter @safeplace/moderation-console tokens`. A test fails when it
    is stale.
- `src/dev/`: fixtures, loaded only in dev builds.

### Media in the browser

- The task screen asks `console.review_media_ticket` for a 60-second ticket and
  loads `${VITE_REVIEW_MEDIA_URL}/review/media?ticket=…`. It never sees a
  storage path or a signed URL.
- Images render blurred and grayscale until revealed. Reveal and colour are
  logged through `console.review_log_reveal`.
- `draggable=false`, the context menu is blocked, and nothing is stored.
- The blur is wellbeing; the claim is the access control.

## Staff accounts

Staff are dedicated auth accounts (`app_metadata.staff = true`, no app profile)
with TOTP. The first account is bootstrapped with the service role:

```bash
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
  pnpm --filter @safeplace/moderation-pipeline bootstrap-staff <email> <reviewer|admin|senior_admin> [display name]
```

- The script creates or reuses the auth user and writes `staff.members` through
  `moderation.staff_upsert_member`, which refuses app accounts and leaves an
  existing member untouched.
- It prints a one-time invite link. Pass it on privately.
- The new staff member opens the invite link, sets a password
  (`/login/set-password`), then enrolls 2FA (TOTP). The set-password screen
  lands with its own change; until it is merged, an invite link cannot complete
  onboarding.
- Later invites come from the staff screen ("הזמנת איש צוות"): it calls the
  pipeline's `POST /staff/invite` with the senior admin's access token and shows
  the one-time link to pass on (or a recovery link when onboarding was never
  finished). No email is sent.
- The link lasts 1 hour (Supabase's Auth email OTP expiry default); the screen
  says so. The lab's "24 hours" was changed (lead decision 2026-11-30).

## Settings (8b)

- `console.config_get` returns both config tables; the keys in
  `moderation.config_editable_keys()` are editable, and everything else (region
  blur included) is locked until added there. A senior admin saves with a
  reason (`console.config_set`, one key per call, audit-logged old → new).
- The column types and the tables' check constraints are the validation, so
  direct writes obey them too:
  - audit retention ≥ 730 days and removed-media hold ≥ 90 days (raise only);
  - claim and case locks ≤ 240 minutes; SLA windows ≤ 10080 minutes (7 days);
  - the ladder: 1–6 known steps, never stepping down;
  - model ids (and `price_per_1k` keys) match `^[a-z0-9][a-z0-9.-]{0,63}$`;
  - `price_per_1k` values are non-negative numbers. Its card on the
    classification tab is not in the lab.
- An SLA pause window lasts at most 4 days.
- Settings apply to new work only: SLA deadlines are set once, at creation.
- The SLA tab also lists the Shabbat / Yom Tov pause windows; senior admins add
  and remove them with a reason. This list is not in the locked lab.

SLA pause windows (Shabbat and Yom Tov, next 12 months) are seeded the same way
with `pnpm --filter @safeplace/moderation-pipeline seed-sla-pauses`.

## Hosted setup (Eli's steps)

1. **Apply the migrations.** Apply `supabase/migrations/20261122*` to the hosted
   project, with Eli's approval.
2. **Expose the schemas.** Dashboard → API settings → Exposed schemas:
   - add `console`;
   - add `moderation` too if it is not exposed yet: the pipeline, the media
     proxy and the scripts call it with the service role;
   - `staff` must stay unexposed.

   Locally, `supabase/config.toml` `api.schemas` already lists both.
3. **Set the worker env.** On the moderation-pipeline deployment, set
   `REVIEW_CONSOLE_ORIGIN` to the console's origin, the only origin granted CORS
   on `/review/media` and `/staff/invite`. Invite links land on
   `<origin>/login/set-password`, which must be in Auth's redirect allow-list.
4. **Bootstrap the first account.** Run `bootstrap-staff <eli's email>
   senior_admin` and `seed-sla-pauses` against hosted.

The console's own static deploy is part of production plumbing. In 8a it runs
locally.
