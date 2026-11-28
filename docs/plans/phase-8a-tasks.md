# Phase 8a — Implementation tasks

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship milestone 8a of `docs/plans/phase-8-admin-portal.md`:
- the data tier;
- penalty enforcement;
- the review area;
- admin cases, penalties, appeals, the user page and the audit log;
- the phone surfaces;
- the staff bootstrap script.

**Architecture:**
- Postgres is the authority. Staff reach data only through SECURITY DEFINER functions
  in an exposed `console` schema, which check role and aal2 and write the audit log.
- Every visibility and staff-shaping rule is a pure function in
  `packages/visibility-policy` with a SQL mirror. PGlite parity tests prove the two
  agree.
- The console is a Vite + React DOM SPA (`apps/moderation-console`) that matches the
  locked lab pixel for pixel.

**Tech stack:**
- Supabase (Postgres 15+, RLS, Storage, Auth MFA); PGlite + vitest for DB tests;
- TypeScript strict; Vite 5 + React 19.1 (the workspace React version) + React Router 6 for the console;
- Expo / React Native for the 3 phone surfaces.

**Source of truth:** the phase plan §2–§7 (decisions, model, data tier, clients,
screens) and §10 (Eli's answers), plus `docs/design/phase-8-admin/admin-lab.html` and
`reference/*.png` (locked). Where this file and the phase plan disagree, the phase plan
wins: fix this file.

**How each task is run:**
- TDD. Write the listed tests first, see them fail, implement, see them pass, then run
  `pnpm --filter <pkg> test` and `typecheck`, then commit.
- SQL follows the house style of the existing migrations:
  - `security definer set search_path = ''`;
  - fully qualified names;
  - `revoke all … from public, anon` and an explicit `grant … to authenticated,
    service_role`;
  - a header comment explaining *why*.
- Each migration gets a PGlite test file in `packages/db-testing/src/__tests__/`.
- Enum `add value` statements go in their own migration file, because PGlite applies
  each file in one transaction (see `20261030100000_review_reasons.sql`).

---

### Task 0: ADRs and doc updates (no code)

**Files:**
- Create: `docs/decisions/0020-staff-identity-and-roles.md` … `0025-dedupe-override-propagation.md`
  (titles in the phase plan §8, template `docs/decisions/0000-template.md`).
- Modify: `docs/decisions/README.md` (index).
- Modify: `docs/legal/legal-tracker.md`:
  - add #29–#32 (phase plan §9);
  - add Phase 8 notes on #7, #9, #21, #27;
  - change the count to 32.
- Modify: `docs/decisions/open-questions-backlog.md`:
  - §K: dedupe override → resolved by ADR 0025;
  - SLA targets → set (§3.6 of the phase plan; Shabbat pause);
  - windows/decay → ADR 0023;
  - reporter notification → stays "no" (Eli).

- [ ] Write the six ADRs (Context / Decision / Alternatives / Consequences). Each cites the forks in phase plan §2 it records.
- [ ] Update the tracker, the backlog and the ADR README.
- [ ] Commit `docs(phase-8): ADRs 0020-0025, legal #29-32, backlog`.

### Task 1: visibility-policy — account and lifecycle rules

**Files:**
- Modify: `packages/visibility-policy/src/types.ts`, `src/rules.ts`, `src/index.ts`.
- Modify: `packages/shared-types/src/entities.ts` (`AccountStatus` gains `banned`).
- Test: `packages/visibility-policy/src/__tests__/enforcement.test.ts` (new); extend
  `rules.test.ts`, `post-rules.test.ts`, `uploader-state.test.ts`.

**Interfaces:**
```ts
export type MediaClassification = "unclassified" | "general" | "pending_review" | "contains_women" | "removed";
export type AccountState = { status: "active" | "banned"; suspendedUntil: Date | null };
export type WriteAction = "post" | "comment" | "message" | "message_request" | "profile_edit"
  | "media_upload" | "interaction" | "report" | "appeal";
export function accountWriteAllowed(account: AccountState, action: WriteAction, now: Date): boolean;
// PostContext / CommentContext gain: authorBanned: boolean; removed: boolean
// canViewProfilePhoto photo arg gains: ownerBanned: boolean
// UploaderMediaState gains "removed"
```

**Tests:**
- `accountWriteAllowed`:
  - banned → false for every action except `appeal`;
  - suspended (`suspendedUntil > now`) → false for post, comment, message,
    message_request, profile_edit, media_upload; true for interaction, report, appeal;
  - suspendedUntil in the past or null → all true.
- `canViewMedia`: `removed` → false for a viewer **and for the uploader**; the other
  lifecycle values are unchanged.
- `canViewPost` / `canViewComment`:
  - `authorBanned` → false for everyone, including the author;
  - `removed` → false for everyone, including the author;
  - existing cases unchanged.
- `canViewProfilePhoto`: owner banned → false, including the owner.
- `resolveUploaderMediaState({classification:'removed'})` → `"removed"`.

- [ ] Write the tests; run `pnpm --filter @safeplace/visibility-policy test` and see them FAIL.
- [ ] Implement; tests PASS; `typecheck` across the workspace (callers of changed contexts: api-client viewer/post builders, mobile). Fix callers by passing the new fields.
- [ ] Commit `feat(visibility-policy): account enforcement and removed lifecycle rules`.

### Task 2: visibility-policy — staff rules, ladder, SLA

**Files:** Create `packages/visibility-policy/src/staff.ts` (re-exported from index);
test `src/__tests__/staff.test.ts`.

**Interfaces:**
```ts
export type StaffRole = "reviewer" | "admin" | "senior_admin";
export interface StaffActor { userId: string; role: StaffRole; active: boolean; aal: "aal1" | "aal2"; reviewEntryAcknowledged: boolean }
export interface ReviewTaskRecord { id: string; reason: ReviewReason; contextKind: ContextKind; text: string | null;
  groupName: string | null; uploaderId: string; reporterId: string | null; reportCategory: string | null;
  reporterNote: string | null; uploaderNote: string | null; aiLevels: Partial<Record<ContentGroup, number | "uncertain">> | null;
  claimedBy: string | null; claimedUntil: Date | null; priorDeciders: readonly string[] }
export type ContextKind = "public" | "followers" | "group" | "family" | "message" | "profile" | "comment";
export type AiAnswerMode = "blind" | "blind_then_feedback" | "shown";
export function staffAllowed(actor: StaffActor, min: StaffRole): boolean;           // active && aal2 && rank>=min
export function canSignReviewMedia(actor: StaffActor, task: ReviewTaskRecord, now: Date): boolean;
export function canDecideReviewTask(actor: StaffActor, task: ReviewTaskRecord, now: Date): boolean;
export function reviewerTaskView(task: ReviewTaskRecord, mode: AiAnswerMode): ReviewerTaskView; // uploader "A", reporter "B"; family/message → no group name; aiLevels only when mode==="shown"
export function adminCaseView(c: CaseRecord): AdminCaseView;  // media as {id, levels|null, removed} chips, never a path; reporter {reliability}, identity hidden
export function canDecideAppeal(actor: StaffActor, penalty: PenaltyType): boolean; // permanent_ban ⇒ senior_admin
export function ladderProposal(activeStrikes: number, ladder: readonly PenaltyType[]): PenaltyType; // ladder[min(active, len-1)]
export function slaDue(created: Date, minutes: number, pauses: readonly {start: Date; end: Date}[]): Date; // working minutes, skipping pauses
export function slaState(created: Date, due: Date, now: Date, pauses, atRiskRatio: number): "ok" | "risk" | "late";
```

**Tests:**
- `staffAllowed`:
  - aal1 → false;
  - inactive → false;
  - reviewer cannot do admin; admin can do reviewer; senior can do all.
- `canSignReviewMedia`:
  - reviewer with an active claim → true;
  - claim expired → false;
  - another reviewer's claim → false;
  - admin with a claim but without acknowledgement → false;
  - admin with a claim and acknowledgement → true.
- `canDecideReviewTask`: a reviewer in `priorDeciders` → false (two-eyes, fork 7);
  otherwise as in `canSignReviewMedia`.
- `reviewerTaskView`:
  - never contains `uploaderId` or `reporterId` (deep-scan the keys);
  - a family/message context drops `groupName`;
  - `aiLevels` is present only in mode `shown`.
- `adminCaseView`: the JSON never contains `storage_path` or any `/`-shaped object path.
- `canDecideAppeal`: admin and a permanent ban → false; senior → true; admin and a 7d
  suspension → true.
- `ladderProposal`: 0→warning, 1→suspension_24h, 2→7d, 3→ban, 9→ban.
- `slaDue`:
  - no pauses → created + minutes;
  - a pause straddling the window adds its overlap;
  - created inside a pause starts the clock at the pause end.

- [ ] Tests FAIL → implement → PASS → commit `feat(visibility-policy): staff rules, ladder proposal, SLA with pauses`.

### Task 3: harness support for staff JWTs

**Files:** Modify `packages/db-testing/src/harness.ts`; seed helper
`packages/db-testing/src/staff-seed.ts` (new).

- `asStaff(userId, { aal = "aal2", sessionId = "s1" })`: role `authenticated`, claims
  `{sub, role, aal, session_id, app_metadata:{staff:true}}`.
- `seedStaff(db)`: inserts 3 auth users with `raw_app_meta_data = {"staff":true}` (keys
  `STAFF.reviewer`, `STAFF.reviewer2`, `STAFF.admin`, `STAFF.senior`), plus
  `staff.members` rows (after Task 4 exists). Export ids.

- [ ] Implement with the next task (its tests use it); commit together.

### Task 4: migration `20261122100000_staff_identity.sql`

Contents (phase plan §4.1):
- schema `staff`;
- `staff.staff_role` enum;
- `staff.members`, `staff.review_entries`;
- `handle_new_user` early return for staff. Re-create it from its latest body
  (`20261030100100_content_levels.sql`) verbatim plus the guard;
- `staff.current_role()`, `staff.require(min staff.staff_role)`, `visibility.is_staff()`;
- moving the `moderation_actions` FKs to `auth.users`;
- dropping `appeal_different_moderator`.

**Test:** `staff-identity.test.ts`.
- `current_role()` is null for a user, for aal1 and for a deactivated member; it returns
  the role for aal2.
- `require('admin')` raises for a reviewer.
- A staff auth user gets no profile row.
- Clients have no grants on `staff.*`: `select` from `staff.members` as `authenticated`
  is denied.

- [ ] Test FAIL → migration → PASS → commit `feat(db): staff identity, roles and aal2 guard`.

### Task 5: migrations `20261122100100_phase8_enum_values.sql` + `20261122100200_account_enforcement.sql`

- Enum values: `media_classification` + `removed`; `account_status` + `banned`.
- Enforcement (phase plan §4.4):
  - `profiles.suspended_until`; `posts/comments/messages.removed_at`;
  - `visibility.account_write_allowed(action text)`;
  - restrictive policies on every client-writable table (list in plan §4.4);
  - a trigger on `profiles` that blocks changes to `display_name/bio/avatar_media_id`
    while suspended;
  - `post_visible` / `comment_visible` gain the banned-author and `removed_at` checks;
  - `profiles_select` hides banned profiles (except none: the banned user also cannot
    read their own row; they use `my_account_restriction`);
  - `media_url_permitted` / `levels_visible` / `avatar_permitted` refuse `removed`,
    including for the uploader;
  - `media_levels_match_lifecycle` allows `removed`;
  - ~~`find_resolved_by_hash` ignores `removed` sources.~~ (superseded 2026-11-28: `find_resolved_by_hash` matches `removed` sources and prefers them, so a re-upload of removed bytes stays removed; migration `20261122100350_enforcement_hardening` M5).

**Tests:**
- `enforcement.parity.test.ts`: for each `WriteAction` × {active, suspended, expired
  suspension, banned}, the DB outcome of a representative insert/update equals
  `accountWriteAllowed`. Use seeded users with direct `update profiles set …` through
  `raw`.
- `removed-content.parity.test.ts`:
  - a viewer matrix × {post removed, comment removed, author banned, media removed}
    agrees with `canViewPost` / `canViewComment` / `canViewMedia`;
  - the uploader of removed media gets `storage_path` null.
- Re-run the whole db-testing suite: the existing parity suites must stay green.

- [ ] Tests FAIL → migrations → PASS (full `pnpm --filter @safeplace/db-testing test`) → commit `feat(db): suspension and ban enforcement, removed content`.

### Task 6: migration `20261122100300_moderation_console.sql`

Contents (phase plan §4.3):
- **Tables:** lanes and claims on `review_queue`, `review_skips`, `media_decisions`,
  `conduct_cases`, the new `moderation_actions` columns, `moderation.rules` seeded with
  the 11 keys and the accepted Hebrew names from the lab, `legal_holds`,
  `authority_reports`, `audit_log` (append-only trigger), `moderation_config`,
  `sla_pauses`.
- **Functions:** `moderation.sla_due(created_at, minutes)` (mirror of `slaDue`),
  `moderation.audit(...)`.
- **Report routing v2:** replace `enqueue_report_for_review` per phase plan §3.5.
- **Pipeline:** `complete_classification_job` / `fail_classification_job` /
  `appeal_classification` set `lane` and `sla_due_at`.
- **Scheduled:** `purge_removed_media()` and `purge_audit_log()` (schedule guarded as in
  `20261020130100`).

**Tests:**
- `report-routing-v2.test.ts`: each row of the plan §3.5 table.
- `sla.parity.test.ts`: `moderation.sla_due` equals `slaDue` on 10 generated cases with
  pauses.
- `audit-log.test.ts`: update/delete raise for every role, including service.
- Existing `report-routing.test.ts`: update to the new routing; keep its "ten reports,
  ten items" assertion.

- [ ] FAIL → migration → PASS → commit `feat(db): moderation console tables, routing v2, SLA`.

### Task 6b: hardening migration `20261122100350_enforcement_hardening.sql` (from the security review, 2026-11-28)

Write a TDD test for each item. One commit:
`fix(db): enforcement hardening from security review`.

1. **(H1) Removed-media bytes must not be deletable by users.**
   - A `before delete` trigger on `media_items`, for client roles
     (`current_user in ('authenticated','anon')`): raise when
     `old.classification = 'removed'` or an active legal hold covers it. The trigger
     fires on a cascade from a post or comment delete too, so deleting such a post
     fails during the hold.
   - `queue_orphaned_objects` skips `old.classification = 'removed'` unless
     `moderation.purge_removed_media` is running (transaction-local flag, like
     `moderation.purging`).
2. **(M1)** Messages: an update maps to `message` (a suspended user can't edit message
   text). Add the parity row.
3. **(M2) A banned user's session reads nothing.**
   - Add a `viewer_banned()` short-circuit to `post_visible`, `comment_visible`,
     `media_select` / `media_url_permitted` (the uploader branch included), the
     conversations, messages and message_requests select policies, and
     `profiles_select` (already done).
   - TS: `Viewer` gains `banned: boolean`. `canViewPost`, `canViewComment`,
     `canViewMedia`, `isMediaRowVisible` and `canViewProfilePhoto` return false when
     `viewer.banned`. Unit tests plus parity.
4. **(M3) A staff JWT reads no app content.** App read predicates (post, comment,
   media, profiles, messages, follows, likes, saves, groups, family spaces) require
   that the caller has a profile and `not visibility.is_staff()`. Staff read only
   through `console.*`. Add a parity row: a staff caller sees zero rows everywhere.
4b. **(M4) Messages:**
   - `removed_at` hides a message from both parties;
   - a banned sender's messages and message requests are hidden (Claude's call,
     consistent with "ban = gone"; flag to Eli).
5. **(M5) Re-uploaded removed bytes.**
   - `find_resolved_by_hash` also returns `removed` sources.
   - The worker copies `removed` onto the new row (provider dedupe, `copy:<id>`), with
     a `media_decisions` row `propagated_from` the source decision. No conduct case
     (fork 19).
   - Touches `services/moderation-pipeline` (the dedupe step) and its tests.
6. **(M6)** The client insert of `media_items` requires `blurred_storage_path is null`.
   Only the pipeline sets it.
7. **(L1)** `appeal_classification`:
   - revoke from public and anon; re-check `account_write_allowed('appeal')`;
   - a banned user may appeal only `removed` media;
   - accept `removed`, which goes to a reviewer other than the decider. Its lane comes
     from the trigger.
8. **(L2) Grants:**
   - `follower_count`, `following_count`, `group_member_count`, `avatar_permitted`
     and the 0002 helpers: revoke from public and anon, grant to authenticated and
     service_role;
   - `visibility.is_banned`: revoke from authenticated.
9. **(L3)**
   - `staff.require` becomes VOLATILE; console functions call it with `perform` first.
   - `alter default privileges in schema staff revoke execute on functions from public`.
10. **(L4) Unknown account statuses fail closed.** In `account_write_allowed`, a
    status not in ('active','banned') → false for all actions. TS `AccountState.status`
    gains `"inactive"` (every other DB status maps to it), with all writes false.
    Parity.
11. **(L5) A suspended user cannot create a group or Family Space**: insert maps to
    `post`. Joining and accepting invites stay `interaction` (§10 q5). Claude's call;
    flag to Eli.
12. **(L6)** `profiles_account_guard`: `avatar_media_id` must reference a media row
    whose `uploader_id` is the profile owner (or be null).
13. **(L7)** Penalized users can't see staff ids. Column privileges on
    `moderation_actions` for `authenticated`: every column except
    `decided_by_moderator_id` and `appeal_decided_by_moderator_id`.
14. **(Task 6 concern 1)** A `dangerous_content` report against a user goes to lane
    `urgent` (§3.6 wins over the §3.5 table row).
15. **(Task 6 concern 2)** A conduct case survives deletion of its content.
    - The content FKs on `conduct_cases` become `on delete set null`.
    - A new column `content_snapshot jsonb` (text, author id, kind, created_at; no
      media) is filled at case creation.
    - It is purged with the case after `removed_media_hold_days` once resolved, or
      kept under a legal hold.
    - Note the snapshot retention on legal #29.

### Task 7: migration `20261122100400_console_review_api.sql`

Contents (phase plan §4.2, review block):
- `console` schema;
- `review_list`, `review_claim`, `review_release`, `review_get`, `review_media_ticket`,
  `review_log_reveal`, `review_decide`, `review_skip`, `review_my_history`,
  `review_enter`, `me`;
- `moderation.review_media_tickets` and `moderation.redeem_review_media_ticket`
  (service role), redeemed by the pipeline service's `GET /review/media` proxy. No
  storage policy and no path for staff (ADR 0021 amendment 2026-11-28).

`review_decide`:
- writes `media_decisions` for the item and every SHA-256 copy;
- sets levels and classification, or `removed`;
- resolves the task and the copies' open tasks;
- a prohibited verdict opens a `prohibited_media` conduct case for this task's uploader
  only;
- resolves classification appeals;
- returns `ai_levels` in mode `blind_then_feedback`.

**Test:** `console-review.test.ts`.
- Role gates and aal1 are refused.
- A claim's lock is respected, and the lock expiry is derived.
- Skip hides the task from the skipper; the second skip marks it stuck.
- Without a claim, the media path is refused.
- An admin without `review_enter` is refused.
- Propagation to 2 SHA copies.
- A prohibited verdict leads to `removed` and a case.
- Two-eyes on a classification appeal of a reviewer decision.
- The audit row exists for each call.
- `review_get` output passes the same anonymization check as `reviewerTaskView`
  (parity).

- [ ] FAIL → migration → PASS → commit `feat(db): console review API`.

### Task 8: migration `20261122100500_console_admin_api.sql`

Contents (phase plan §4.2, admin and app-facing blocks):
- `cases_list`, `case_take`, `case_release`, `case_get`, `case_message_context`,
  `case_reveal_reporter`, `case_decide`, `appeal_decide`;
- `legal_hold_set`, `legal_hold_release`, `authority_report_record`;
- `user_get`, `user_search`, `audit_list`;
- `public.my_account_restriction`, `public.appeal_penalty`;
- `appeal_classification` accepts `removed`.

**Test:** `console-admin.test.ts`.
- **Ladder:**
  - the proposal from active strikes;
  - expired strikes are ignored;
  - "lower with reason" requires the reason;
  - permanent ban requires `confirm_name`.
- **Direct `minors_risk`:** ban + hold + authority record required.
- **Message context:**
  - 5 messages, then +10 only with a reason;
  - media appears only as chips.
- **Grouped decision** resolves the selected sibling reports.
- **False report** opens a case against the reporter.
- **Appeals:**
  - an admin cannot decide a ban appeal; a senior can;
  - overturn restores the content and status and voids the strike;
  - reduce replaces the action.
- **`my_account_restriction`** for none / suspended / banned.
- **`appeal_penalty`:**
  - once per action;
  - allowed when banned.
- **`user_get`** has no follower or membership lists.
- **`audit_list`** is scoped per role.
- **`case_get`** passes the `adminCaseView` parity check (no paths).

- [ ] FAIL → migration → PASS → commit `feat(db): console admin API and penalty appeals`.

### Task 9: scripts

**Files:**
- `services/moderation-pipeline/scripts/bootstrap-staff.ts` (service role: creates the
  auth user with `app_metadata.staff=true`, inserts `staff.members`, prints the invite
  link from `auth.admin.generateLink({type:'invite'})`);
- `services/moderation-pipeline/scripts/seed-sla-pauses.ts` (uses `@hebcal/core` with
  Jerusalem: candle-lighting to havdalah for Shabbat and Yom Tov, the next 12 months;
  upsert into `moderation.sla_pauses`).

**Tests:** pure helper `shabbatWindows(from, to)` unit-tested (a known Friday/Saturday
pair; Pesach first day).

- [ ] FAIL → implement → PASS → commit `feat(moderation): staff bootstrap and SLA pause seeding scripts`.

### Task 10: console RPC wrappers (contract tests)

**Lead decision (2026-11-28): no `@safeplace/console-client` package.**
- The typed wrappers live in the console:
  `apps/moderation-console/src/api/{session,review,admin}.ts`. Each one is an
  interface the screens use, plus a Supabase implementation over
  `supabase.schema('console').rpc(...)`.
- The mobile app never imports the console app, so staff calls never reach the
  phone bundle. A separate package would add nothing.
- The account calls used by mobile (`getAccountRestriction`, `appealPenalty`) live
  in `packages/api-client/src/account.ts` (Task 15).

**Remaining work: contract tests of the `src/api` wrappers against PGlite.**
- Run them through `packages/db-testing` `supabase-adapter`, following the pattern
  of `api-client-flows.test.ts`.
- One happy path per wrapper.
- Error mapping (forbidden, not claimed, claim expired, needs senior, needs
  reason, not found, network) checked against the SQL error codes.

- [ ] FAIL → implement → PASS → commit `test(console): contract tests of the console RPC wrappers`.

### Task 11: `apps/moderation-console` scaffold and shell

**Files:**
- `apps/moderation-console/{package.json,index.html,vite.config.ts,tsconfig.json}`;
- `src/main.tsx`, `src/App.tsx` (router + role guard);
- `src/theme/tokens.css` (generated from `@safeplace/design-tokens` by
  `scripts/tokens-css.ts`, test asserts sync);
- `src/components/*` (Button, Field, Check, Radio, Pill, Tabs, Table, SlaPill, Dialog,
  Drawer, Empty, Skeleton, Shell [side rail locked], Icon);
- `src/copy/*.ts`;
- root `package.json` script `console`.

Layout values come from the lab CSS (`.desk`, `.c-*` rules), verbatim.

**Tests:** vitest + @testing-library/react:
- the role guard routes a reviewer away from `/admin/*`;
- `Shell` renders the nav for each role;
- the `SlaPill` state classes.

- [ ] FAIL → implement → PASS → commit `feat(console): app scaffold, tokens, shell, components`.

### Task 12: console auth screens

`login`, `mfa`, `mfaEnroll`, `deactivated`, `noAccess` (lab names).
- Supabase `signInWithPassword`, `mfa.listFactors`, `enroll`, `challenge`, `verify`.
- aal2 is required before any route.

**Tests:** form state machine (aal1 → mfa; no factor → enroll; deactivated error →
deactivated screen).

- [ ] FAIL → implement → PASS → commit.

### Task 13: review area screens

`rQueue`, `rQueueEmpty`, `rLoading`, `rTask` (+ revealed / graphic / multi /
lockExpired / error states), `rProhibited`, `rSkip`, `rFeedback`, `rHistory`,
`rAsAdmin`, `aEnterReview` (lab).

Media is fetched only for the claimed task, through a 60-second ticket
(`console.review_media_ticket`) redeemed by the pipeline's `GET /review/media` proxy
(ADR 0021 amendment 2026-11-28); never a storage path or a signed URL. It renders with CSS
blur+grayscale until revealed; `draggable=false`; the context menu is blocked; nothing
goes to storage. Keyboard map per phase plan §5.1.

**Tests:**
- the level picker's keyboard;
- submit is disabled until 4 levels are chosen;
- reveal calls `review_log_reveal`;
- a lock-expired banner when `claimed_until` passes.

- [ ] FAIL → implement → PASS → commit.

### Task 14: admin area screens (8a)

`aCases`, `aCasesEmpty`, `aLoading`, `aError`, `aCaseReport`, `aCaseMessage`,
`aExpandReason`, `aCaseProhibited`, `aCaseAppeal` (both kinds), `aPenalty`,
`aBanConfirm`, `aMinors`, `aUser`, `aAudit`, `aAuditEntry`. `/admin` redirects to cases
in 8a.

**Tests:**
- the penalty dialog's proposal and "lower needs reason";
- the ban confirm enables only on an exact name;
- the minors form requires a reference;
- the appeal "requires senior" state for an admin on a ban.

- [ ] FAIL → implement → PASS → commit.

### Task 15: mobile surfaces

**Files:**
- `packages/api-client/src/account.ts` (`getAccountRestriction`, `appealPenalty`);
- `apps/mobile/src/screens/restriction/*` (banner, blocked sheet, appeal-sent, banned
  screen, `copy.ts`);
- hook into the app layout (banned → replaces the app);
- feed (banner);
- compose / comment / "+" (open the sheet instead of failing);
- the `removed` state in post media (placeholder `המדיה הוסרה`).

**Tests:**
- api-client flows against PGlite;
- mobile model tests for the error → sheet mapping.

- [ ] FAIL → implement → PASS → commit.

### Task 16: verification and docs

- [ ] `pnpm typecheck && pnpm lint && pnpm test` from the root, uncached (`pnpm turbo run typecheck lint test --force`); quote the totals.
- [ ] Pixel compare:
  - console screens: Vite dev server + the `scripts/pixel-compare` flow at 1440×900
    against `docs/design/phase-8-admin/reference/`;
  - phone screens: Expo web at 390×844;
  - in WSL use Edge headless.
- [ ] `/visibility-audit` on: posts, comments, profiles, `media_items_visible`, storage policies, every `console.*` function.
- [ ] Docs:
  - `moderation-pipeline.md` §4–7;
  - `visibility-model.md` §4b "Staff access";
  - `data-model.md` Phase 8 notes;
  - `content-categories.md` §2;
  - `apps/moderation-console/README.md`.
- [ ] Progress log in the phase plan; hosted migration apply only with Eli's approval (and his `console` exposed-schema step); bootstrap Eli's senior-admin account.
