# Phase 8 — Admin and human-review portal: plan and implementation handoff

Written 2026-11-14 in the Phase 8 planning session. Every decision below was made with
Eli, one fork at a time (§2 lists them). Do not re-litigate them. Anything not covered
here is an open question (§10): ask Eli, don't guess (CLAUDE.md §3).

Branch: `phase-8-admin`, from `origin/main` @ `d513d50` (Phase 4 and the classifier
cascade are merged into main).

Status: **plan approved; lab LOCKED by Eli 2026-11-22 as-is** (Q1–Q5 defaults are the
shipped choices). Reference PNGs are in `docs/design/phase-8-admin/reference/`.
§10 is answered.

Per Eli, the same session that planned this phase implements it. Implementation of
8a starts 2026-11-22.

## 0. What this phase delivers

- **One internal web app with two areas:**
  - a **review area** where a hired team classifies images;
  - an **admin area** where admins judge people (cases, penalties, appeals), watch
    operations, tune the pipeline and manage staff.
- **Database enforcement of penalties:** suspension and ban.
- **Three small phone surfaces**, so a restricted user knows why and can appeal.

It closes pilot blocker 2 (roadmap): today nobody can work `moderation.review_queue`
without SQL, and `account_status` is enforced nowhere.

Built in two milestones (§7):
- **8a** — data tier, enforcement, phone surfaces, review area, admin cases, penalties,
  appeals, user page, audit log, staff bootstrap script.
- **8b** — dashboards, reviewer stats, classifier health, abuse patterns, settings UI,
  staff-management UI.

## 1. Design: lab, then lock

- **Lab:** `docs/design/phase-8-admin/admin-lab.html`, in the conventions of
  `docs/design/phase-4-feed/feed-lab.html`:
  - single HTML file with the lab panel on the left;
  - `?bare=1&screen=<name>` renders one screen;
  - real Hebrew copy;
  - tokens from `packages/design-tokens`.
- **Frames:** desktop screens at **1440×900**, phone screens at **390×844**.
- **Images:** anything image-related is a placeholder (striped or blurred block). The
  lab contains no real image.
- **Screen names:** listed in §6 and in the lab panel.
- **After Eli locks it:**
  - reference PNGs go to `docs/design/phase-8-admin/reference/*.png`;
  - implementation must match them pixel by pixel (`scripts/pixel-compare`, at
    1440×900 for console screens and 390×844 for phone screens).
- **Open design questions for Eli** (lab panel, Q1–Q5; the defaults are shown in every
  screen until Eli locks them):
  - Q1 console navigation: side rail / top bar;
  - Q2 image frame in the review item: dark / light;
  - Q3 level picker: 0/1/2 segments with a rubric line / level cards with definitions;
  - Q4 table density: comfortable 52 px / compact 42 px;
  - Q5 SLA indicator: countdown text / countdown + bar.
- **State controls** (also in the panel, not design choices): task reason, context,
  AI-answer mode, penalty-appeal kind, preview zoom.
- **Phone screens reuse Phase 4.** The 5 phone screens reuse the Phase 4 lab's phone CSS
  and helpers verbatim, with Eli's locked Phase 4 choices, so they match the shipped
  feed.
- **Copy status:**
  - Hebrew copy for staff screens is engineering-drafted. Eli edits it in the lab.
  - Copy users see (the three phone screens, rule names shown to users) is Eli's
    product copy; the lab carries drafts marked as such.

## 2. Product decisions (Eli, 2026-11-05 … 2026-11-14)

| # | Fork | Decision |
|---|---|---|
| 1 | Who works where | Two scopes. A **review area** for a hired image team. An **admin area** with dashboards and everything system-admin. Reviewers never reach the admin area. An admin may enter the review area after a warning ("this leads to possibly improper media") and an explicit confirm. |
| 2 | Work split | **The team classifies media; admins judge people.** Reviewers only answer media questions: set the four group levels, or mark the image prohibited. They never penalize, never see user history. Everything about people lives in the admin area. A level-3 verdict removes the media and opens a conduct case; the admin decides the penalty from the verdict without seeing the image. |
| 3 | Sites | **One web app, two areas** (`/review`, `/admin`), one login, role-gated. |
| 4 | Devices | **Desktop-first** for both areas, 1440×900, usable down to 1280. |
| 5 | Staff identity | **Dedicated staff accounts with 2FA.** Not app accounts: no profile, invisible in the app. Created by invite only. The first senior admin (Eli) is bootstrapped by script. TOTP 2FA required, and the database rejects staff calls without it. Instant deactivation. |
| 6 | Roles | `reviewer` / `admin` / `senior_admin` (§3.2). Eli is the first senior admin. |
| 7 | Two pairs of eyes | **Applies to reviewers only.** An uploader's appeal of a reviewer's decision goes to a different reviewer. Admin decisions may be appealed to any admin, including the original decider. A permanent-ban appeal needs a senior admin. (Clarifies `07` §6.3, see §9.) |
| 8 | Image display | **Blurred until revealed, graded.** Every image loads blurred and grayscale; reveal and colour are separate toggles. AI-prohibited and refusal items carry a "possibly graphic" strip. Short-lived signed URL, no download, no caching. |
| 9 | AI answer | A **senior-admin setting** with three modes: `blind` / `blind_then_feedback` / `shown`. Default `blind_then_feedback`. Needed for HR and for tuning. |
| 10 | Reviewer context | **Text yes, identity no.** The reviewer sees the post or comment text, where it was posted, the task reason, and the report category and note. Uploader and reporter appear as "User A/B". No avatar, no history. |
| 11 | Prohibited verdict | **One reviewer is enough.** The uploader's appeal is the second pair of eyes. |
| 12 | Can't decide | No "unsure" answer. The on-screen rubric says: when torn, **choose the stricter level**. **Skip** takes a reason; after 2 skips the task is marked *stuck* and counted on the admin dashboard. |
| 13 | Task distribution | **Browsable list plus claim.** Claiming locks the task for 10 minutes. No thumbnails in the list. |
| 14 | Missed women | Re-levelling a missed image (e.g. sex 0 → 1) **is not an offense**. The image is re-filtered; no strike. Only deliberate evasion can become a conduct case, and an admin decides it. (Clarifies `07` §5.1, see §9.) |
| 15 | Ladder | **Expiring strikes.** One upheld minor offense is one strike, active 90 days. Active strikes map to a penalty: 1 warning, 2 suspension 24h, 3 suspension 7d, 4 permanent ban. The system proposes the step. The admin may go lower with a written reason. A ladder-reached permanent ban needs an explicit typed confirm. |
| 16 | Enforcement | **Suspended** (24h/7d): can browse, like, save, follow, report and appeal. Cannot post, comment, message, send a message request, or change avatar or bio. Existing content stays visible. **Banned:** can sign in only to a "blocked" screen with the details and an appeal form. Profile, posts and comments are hidden from everyone while banned and restored if an appeal overturns the ban. |
| 17 | Delivery | **Notices wait for the Phase 7 inbox.** Exception (17b): the user is told **only where they are blocked**. That means a suspension banner, a sheet when they try to post (with an appeal form), and a banned screen (with an appeal form). Warnings and content removals reach users silently until the inbox ships. Reporters are never told the outcome (`07` §3.4 starting point). |
| 18 | Dashboards | **Moderation operations plus basic counts:** queues, SLA, stuck tasks, appeals, reviewer throughput, classifier health and cost, worker lag; users, signups, posts and reports per day. All computed from data already stored. **No behavioural analytics or new instrumentation** (CLAUDE.md §8). |
| 19 | Dedupe override | **A reviewer decision propagates to every SHA-256-identical copy** and closes their open tasks. A prohibited verdict removes all copies. A conduct case opens only for the uploader in the decided task. Closes backlog §K. |
| 20 | SLA lanes | Four lanes; times are settings. `urgent` 1h, `images` 4h, `standard` 24h, `appeals` 72h (§3.6). At risk at 75% of the window. |
| 21 | Abuse patterns | **Flags to admins, never automatic.** A nightly job computes signals; crossing a threshold opens a *pattern* case that shows numbers. An admin dismisses it, warns, or opens a conduct case; false reporting is a ladder offense (`07` §3.5). Message-request signals are wired now and go live with Phase 7. |
| 22 | Removed media and authorities | Removed media is hidden from everyone, the uploader included. **Bytes are kept 90 days, then deleted.** A legal hold freezes deletion until a senior admin releases it; "minors risk" sets the hold automatically. **Reporting to authorities is offline:** the admin records agency, date and reference number, and a senior admin is notified. The console never sends anything outside. |
| 23 | Audit log | **Everything, append-only.** Senior admins read all of it, admins read conduct entries, and reviewers see only their own history. Retention is 2 years as a placeholder (legal). |
| 24 | Settings | Senior admins edit pipeline thresholds and models, the AI-answer mode, ladder, SLA, abuse thresholds and hold days. Every change asks for a reason and is audit-logged. **Region blur is shown locked** ("off, waiting for a product decision"); no toggle. |
| 25 | Message reports | The admin sees an **in-console chat-style transcript**: the reported message plus the 5 before it. "Show 10 earlier" asks for a reason and is audit-logged. Text only; media shows as a chip ("media, reviewed separately"). The other party is anonymized. A deep link into the app was considered and rejected: staff are not app users, app RLS lets only participants read a thread, and the app shows media unblurred. |
| 26 | Reviewer quality | **Passive stats only**, no QA sampling: tasks per hour, skips, agreement with the AI (meaningful when the mode is blind), and the share of their decisions changed on appeal. |
| 27 | Scope | Plan and lab cover both areas now. Built in two milestones, 8a and 8b (§7). |

Engineering choices made while writing this plan, inside the approved design. Eli can
veto any of them at lab review:
- Staff RPCs live in an exposed `console` schema (§10 q8 has the alternative).
- Suspension and claim expiry are derived from timestamps, so no cron is needed.
- Write guards are restrictive RLS policies, so no existing policy is rewritten.
- Report routing follows §3.5.
- `moderation_actions` is reused as the decision, strike and appeal record.

## 3. Model

### 3.1 Two kinds of work

| | Media task (review area) | Conduct case (admin area) |
|---|---|---|
| Table | `moderation.review_queue` (existing; "task") | `moderation.conduct_cases` (new) |
| Question | "What levels does this image have?" | "Did this person break a rule, and what follows?" |
| Sources | AI medium band, refusal, prohibited, failed classification, classification appeal, `contains_women` report, `dangerous_content` report on content with media, an admin's "send media for review" | Reports (text, user, message; `dangerous_content` also), a prohibited verdict, an abuse pattern, a penalty appeal |
| Decided by | reviewer (an admin may act as one after the entry warning) | admin; a permanent-ban appeal needs a senior admin |
| Sees media | yes (blurred until revealed) | **never**: labels and chips only |
| Sees people | no (User A/B) | yes (subject, history; the reporter's identity behind a logged click) |

### 3.2 Roles

| Capability | reviewer | admin | senior_admin |
|---|---|---|---|
| Review area: list, claim, decide, skip, own history | ✓ | ✓ (after the entry warning, per session) | ✓ (same) |
| Admin area: cases, penalties, appeals, user page, legal hold, authorities record | — | ✓ | ✓ |
| Decide a permanent-ban appeal; release a legal hold | — | — | ✓ |
| Dashboards (8b) | — | ✓ | ✓ |
| Audit log | own history only | conduct entries | everything |
| Settings, staff management (8b) | — | read | edit |

### 3.3 Media task lifecycle

```
pending ──claim──► in_review (claimed_by, claimed_until = now()+10m)
   ▲                 │  │  │
   │   lock expires  │  │  └─ skip(reason) ─► pending, skip_count+1; on 2 ─► stuck = true (still claimable)
   └─────────────────┘  │
                        └─ decide ─► resolved
                              ├─ levels (0..2 ×4) ─► media general/contains_women + levels
                              │                     ─► same to every SHA-256 copy; close their open tasks
                              └─ prohibited(group) ─► media `removed` (+ all copies)
                                                    ─► conduct case `prohibited_media` for this uploader
```

- **Claims are derived, not swept.** A task is claimable when `claimed_until is null or
  claimed_until < now()`.
- **A reviewer's skips hide the task from that reviewer.**
- **Classification appeal of a reviewer decision:** the RPC refuses claim and decide by
  any reviewer who decided that media before (`media_decisions`).
- **AI decisions:** any reviewer may decide.

### 3.4 Conduct case lifecycle and the ladder

- **Kinds:** `report`, `prohibited_media`, `abuse_pattern`, `penalty_appeal`.
- **Statuses:** `pending → in_review (taken, 30-min lock) → resolved`.
- **Decisions** (each writes `public.moderation_actions` rows and the audit log):
  - **Dismiss.** For a report case, optionally mark it *false report*, which opens a
    `report` case against the reporter with rule `false_reporting`. It is not an
    automatic strike.
  - **Remove content** (text: post, comment or message gets `removed_at`). Can combine
    with a penalty.
  - **Ladder offense:**
    - `proposed = ladder[active_strikes + 1]`, where `active_strikes` counts actions
      with `strike_expires_at > now()` and an appeal status other than `overturned`.
    - The admin may pick a lower step with a reason.
    - Reaching `permanent_ban` requires typing the user's display name to confirm.
    - The decision records one strike (`strike_expires_at = now() + strike_days`).
  - **Direct penalty** (`07` §5.2): pick a rule with a direct track.
    - `minors_risk`: permanent ban, legal hold on the content, and an authorities record
      is required. Senior admins are notified on their dashboard.
    - `physical_threat`: permanent ban.
    - `severe_harassment`: 7-day suspension or ban, admin's choice.
    - `dangerous_misinformation`: content removal plus a warning or a suspension.
    - Direct penalties record no strike unless the admin ticks "also counts as a strike".
  - **Send media for review:** creates a media task in lane `images` (or `urgent`) for
    the case's media; the case stays open showing "waiting for review".
- **Penalty appeal** (from the phone screens): opens a `penalty_appeal` case in lane
  `appeals`.
  - Any admin may decide it, except a permanent ban, which needs a senior admin.
  - **Uphold:** nothing changes.
  - **Reduce:** pick a lower penalty. The original action becomes `overturned` and a new
    action is recorded.
  - **Overturn:** the strike is void, removed content is restored, and suspension or ban
    is lifted.

**Rule catalogue** (`moderation.rules`, seeded; the Hebrew names are Eli's copy):

| key | track | default |
|---|---|---|
| `prohibited_media_sex` / `_violence` / `_religion` | ladder | strike |
| `harassment` | ladder | strike |
| `spam` | ladder | strike |
| `misinformation` | ladder | strike |
| `false_reporting` | ladder | strike |
| `classifier_evasion` | ladder | strike |
| `other_inappropriate` | ladder | strike |
| `severe_harassment` | direct | 7-day suspension or ban |
| `physical_threat` | direct | ban |
| `minors_risk` | direct | ban + hold + authorities |
| `dangerous_misinformation` | direct | removal + warning/suspension |

### 3.5 Report routing (replaces `moderation.enqueue_report_for_review`)

| Report category | Target has media? | Creates |
|---|---|---|
| `contains_women` | yes | one media task per resolved media item, lane `images`; **no conduct case** (fork 14) |
| `contains_women` | no | conduct case, lane `standard` (the admin sees there is no media and dismisses or acts) |
| `dangerous_content` | yes | media tasks in lane `urgent` **and** a conduct case in lane `urgent`; the case shows the media verdict when it lands |
| `dangerous_content` | no | conduct case, lane `urgent` |
| `harassment`, `spam`, `misinformation`, `other` | any | conduct case, lane `standard`; media shows as chips with a "send for review" action |
| any, target `user` | — | conduct case, lane `standard` (the avatar is a chip with "send for review") |

- **One report, one case.** Ten reports on one post are ten cases, as today; collapsing
  them would turn report volume into a signal (`07` §3.1).
- **The case view lists "other open reports on the same content"** and lets the admin
  resolve them together. This is a human choice, never automatic. (Confirm with Eli,
  §10.)
- **Message-request reports** (`09` §3.5) arrive as `message` targets once Phase 7 wires
  them.

### 3.6 SLA lanes

| Lane | Default | Contents |
|---|---|---|
| `urgent` | 1h | AI `ai_prohibited_content` / `ai_refusal` tasks; every `dangerous_content` report |
| `images` | 4h | AI `ai_medium_confidence`, `classification_failed`, `ai_classification_appeal`, `contains_women` reports, "send for review" |
| `standard` | 24h | other report cases, `prohibited_media` and `abuse_pattern` cases |
| `appeals` | 72h | `penalty_appeal` cases |

- `sla_due_at` is set at creation from `moderation_config` and is not recomputed when
  the config changes.
- At risk at 75% of the window; breached at 100%.
- Lists sort by `sla_due_at`.

## 4. Data tier

All new migrations are dated `20261114xxxxxx_*` or later. Every function follows the
Phase 4 rule: revoked from `public, anon`; granted to `authenticated` and `service_role`
only where needed. Every rule gets a PGlite parity test in `packages/db-testing`.

### 4.1 Staff (migration `staff_identity`)

- **Schema `staff`:** no client grants, RLS on.
- **`staff.members`:**
  - `user_id` (PK, references `auth.users`), `display_name`;
  - `role staff_role ('reviewer','admin','senior_admin')`;
  - `active bool`, `invited_by`, `created_at`, `deactivated_at`.
- **`staff.review_entries(user_id, session_id, acknowledged_at)`:** an admin's
  per-session acknowledgement of the media warning. `session_id` is the JWT
  `session_id` claim.
- **`handle_new_user`:** returns early when `new.raw_app_meta_data ->> 'staff' = 'true'`,
  so staff get no profile and no filter settings.
- **Guard functions** (SECURITY DEFINER, `search_path = ''`):
  - `staff.current_role()`: returns the role only when the caller is an active member
    AND `auth.jwt() ->> 'aal' = 'aal2'`; null otherwise.
  - `staff.require(min_role)`: raises otherwise.
  - `visibility.is_staff()`: app-facing RPCs treat a staff caller as no user.
- **`moderation_actions.decided_by_moderator_id` and
  `appeal_decided_by_moderator_id`:** the FKs move from `profiles` to `auth.users`.
  Drop the constraint `appeal_different_moderator` (fork 7). Reviewer two-eyes moves to
  §4.3.

### 4.2 The console API surface

**`console` schema.**
- Functions only. The schema is added to PostgREST's exposed schemas: `config.toml`
  `api.schemas`, and on hosted the API settings, which is Eli's dashboard step.
- Usage is granted to `authenticated`.
- Every function starts with `staff.require(...)`, writes `moderation.audit_log`, and
  returns purpose-shaped rows.
- No staff role gets table grants anywhere.

**Review** (reviewer and up; an admin also needs a `review_entries` row for the current
session):
- `console.review_list(lane?, include_stuck?)`: id, lane, reason, age, `sla_due_at`,
  context kind, media count, is_appeal, stuck. **No text, no media.**
- `console.review_claim(task_id)` and `console.review_release(task_id)`.
- `console.review_get(task_id)`:
  - requires the caller's active claim;
  - returns the anonymized task (`reviewerTaskView`, §4.5);
  - returns `ai_levels` only when the AI-answer mode is `shown`.
- `console.review_media_ticket(task_id, media_item_id)` (ADR 0021 amendment
  2026-11-28; replaces `review_media_path` and the storage signing policy):
  - returns a 60-second ticket under an active claim on that media's task, never a
    storage path (it names the uploader) or a signed URL (a bearer link);
  - audit-logs a `review.media_open` row.
  - The pipeline service's `GET /review/media?ticket=…` redeems it with the service role
    (`moderation.redeem_review_media_ticket`: unexpired, holder still active, claim
    still active) and streams the bytes with `no-store`; any failure is a 404.
- `console.review_log_reveal(task_id, media_item_id, kind)`:
  - `kind` is `reveal` or `colour`;
  - best-effort UI telemetry for the audit log;
  - the blur is a wellbeing measure, not an access control.
- `console.review_decide(task_id, decision jsonb)`:
  - `decision` is `{levels:{sex,violence,religion,addictions}}` or
    `{prohibited:group}`;
  - see §3.3;
  - returns `ai_levels` when the mode is `blind_then_feedback`.
- `console.review_skip(task_id, reason)`: `reason` is one of `need_other_opinion`,
  `personal_conflict`, `cannot_view`.
- `console.review_my_history(limit, before)`.
- `console.review_enter()` (admin): writes `review_entries` and audit.

**Admin** (admin and up):
- `console.cases_list(filter)`: kind, lane, status, SLA, subject handle, summary.
- `console.case_take(id)` and `console.case_release(id)`.
- `console.case_get(id)`:
  - `adminCaseView`: text, media **chips** (`id, group levels or 'pending'`; never a
    path), report data, the reporter's reliability numbers;
  - other open reports on the same target;
  - the subject's history summary.
- `console.case_message_context(case_id, before_count)`:
  - 5 by default; each extra 10 needs a reason and an audit row.
- `console.case_reveal_reporter(case_id, reason)`.
- `console.case_decide(id, decision jsonb)`: dismiss, false_report, remove_content,
  ladder, direct, send_media; see §3.4.
- `console.appeal_decide(case_id, outcome, reduced_to?, note)`.
- `console.legal_hold_set(target, reason)`.
- `console.legal_hold_release(hold_id, reason)`: senior admin only.
- `console.authority_report_record(case_id, agency, reported_on, reference, note)`.
- `console.user_get(user_id)`:
  - status, suspended until, active strikes with expiry;
  - actions with their appeal state;
  - counts: reports filed, % dismissed, reports received;
  - **no follower lists, no content lists** (invariant #5 holds for staff too);
  - links to the cases that concern this user.
- `console.user_search(q)`: exact match on display name, user id, or a reported content
  id.
- `console.audit_list(filter)`: scoped by role, §3.2.
- **8b:**
  - `console.dash_ops()`, `console.dash_reviewers(range)`, `console.dash_classifier(range)`;
  - `console.classification_log(filter)`: rows from `classification_scores` and
    `classification_jobs`, metadata only;
  - `console.config_get()`, `console.config_set(key, value, reason)`;
  - `console.staff_list()`, `console.staff_set_role(...)`, `console.staff_deactivate(...)`.

**App-facing** (in `public`, granted to `authenticated`):
- `public.my_account_restriction()`: `{state: none|suspended|banned, until, rule_key,
  action_id, content_ref, appeal_state}`. It is the only thing the phone screens read.
- `public.appeal_penalty(action_id, note)`:
  - text only, at most 1000 characters;
  - one appeal per action;
  - allowed for suspended and banned callers;
  - opens a `penalty_appeal` case.
- `public.appeal_classification`: extended to accept `removed` media (the uploader's
  appeal of a prohibited verdict). It goes to a reviewer other than the decider.

**Staff invite (8b; 8a uses the bootstrap script).**
- Creating an auth user needs the service role. It is a small HTTP handler beside the
  classification worker (same deploy, same `Request → Response` shape as ADR 0009):
  `POST /staff/invite`.
- It verifies the caller's JWT is an active `senior_admin` at `aal2`.
- It calls `auth.admin.generateLink({type: 'invite'})` with `app_metadata.staff = true`,
  inserts `staff.members`, and returns the **one-time link for the senior admin to pass
  on**. No SMTP needed (backlog §D).
- Bootstrap: `services/moderation-pipeline/scripts/bootstrap-staff.ts <email>
  senior_admin`, run with the service role.

### 4.3 Moderation tables (migration `moderation_console`)

- **`moderation.review_queue` (tasks), added columns:**
  - `lane moderation.lane`, `sla_due_at`;
  - `claimed_by`, `claimed_until`;
  - `skip_count int`, `stuck bool generated (skip_count >= 2)`.
  - `assigned_to` is dropped; `claimed_by` replaces it.
  - Existing `user_report` rows without media are migrated into `conduct_cases` (hosted
    has no real users, so expect none).
- **`moderation.review_skips(task_id, reviewer_id, reason, created_at)`.**
- **`moderation.media_decisions`:**
  - `id`, `media_item_id`, `task_id`, `reviewer_id`;
  - `levels jsonb | null`, `prohibited_group | null`;
  - `previous_classification`, `previous_levels`;
  - `propagated_from uuid null`, `ai_levels jsonb`, `ai_mode`, `created_at`.
  - One row per media item touched, including copies, so an overturn can restore the
    previous state.
- **`moderation.conduct_cases`:**
  - `id`, `kind`, `lane`, `status`, `sla_due_at`;
  - `subject_user_id`, `post_id`, `comment_id`, `message_id`, `media_decision_id`;
  - `report_id`, `report_category`, `reporter_id`, `reporter_note`;
  - `appeal_action_id`, `appeal_note`;
  - `pattern jsonb` (the signal numbers);
  - `taken_by`, `taken_until`, `resolution`, `resolved_by`, `created_at`, `resolved_at`.
- **`public.moderation_actions`, added columns:**
  - `case_id`, `rule_key` (references `moderation.rules`);
  - `strike_expires_at`, `ends_at` (suspension end);
  - `content_ref jsonb` (what triggered it, for the user-facing detail);
  - `appeal_note`, `appeal_decided_at`, `reduced_to_action_id`.
  - Penalty enum: unchanged.
  - The existing SELECT-own policy stays; the phone screens use
    `my_account_restriction` instead.
- **`moderation.rules(key, track, default_penalty, name_he, description_he)`.**
- **`moderation.legal_holds`:**
  - `id`, `media_item_id | post_id | comment_id | message_id | user_id`;
  - `reason`, `set_by`, `set_at`, `released_by`, `released_at`.
- **`moderation.authority_reports`:**
  - `id`, `case_id`, `agency`, `reported_on date`, `reference`, `note`;
  - `recorded_by`, `created_at`.
- **`moderation.abuse_signals(user_id, computed_at, signals jsonb)`:** the latest row
  per user. (8b.)
- **`moderation.audit_log`:**
  - `id bigserial`, `at`, `actor_id`, `actor_role`, `action text`;
  - `target_kind`, `target_id`, `detail jsonb`, `reason`;
  - **append-only:** insert only through `moderation.audit(...)`; no UPDATE or DELETE
    grant to anyone; a trigger raises on update or delete.
  - Retention: `purge_audit_log()` deletes rows older than `audit_retention_days` (730,
    placeholder, legal #31).
  - The purge itself is audit-logged.
- **`moderation.moderation_config`:** one row, like `pipeline_config`.
  - `ai_answer_mode`, `claim_minutes 10`, `case_lock_minutes 30`;
  - `sla_urgent_minutes 60`, `sla_images_minutes 240`, `sla_standard_minutes 1440`,
    `sla_appeals_minutes 4320`, `sla_at_risk_ratio 0.75`;
  - `strike_days 90`, `ladder jsonb ['warning','suspension_24h','suspension_7d','permanent_ban']`;
  - `removed_media_hold_days 90`, `audit_retention_days 730`;
  - `abuse_*` thresholds (8b);
  - `price_per_1k jsonb` (cost estimate per model id).
- **Lifecycle additions:**
  - `public.media_classification` gains `removed`. `media_levels_match_lifecycle`
    allows levels to be either null or kept on `removed`.
  - `posts.removed_at`, `comments.removed_at`, `messages.removed_at`.
  - `public.account_status` gains `banned`.
  - `profiles.suspended_until timestamptz`.
  - The existing enum value `suspended` is left unused and documented as such: a
    suspension is `suspended_until > now()` and needs no expiry job.
- **Pipeline:**
  - `complete_classification_job` and `fail_classification_job` set `lane` and
    `sla_due_at` on the tasks they file.
  - ~~`find_resolved_by_hash` ignores `removed` sources.~~ (superseded 2026-11-28: `find_resolved_by_hash` matches `removed` sources and prefers them, so a re-upload of removed bytes stays removed; migration `20261122100350_enforcement_hardening` M5).
  - The dedupe copy of a decided item copies the reviewer's levels; that already holds,
    since the source row carries them.
- **Scheduled** (pg_cron when present, guarded as in `20261020130100`):
  - `purge_removed_media()` daily: removed media past hold days and not under a legal
    hold → delete the row; the existing orphan queue removes the object.
  - `purge_audit_log()` monthly.
  - `run_abuse_signals()` nightly (8b).
  - Suspensions and claims need no job (derived).

### 4.4 Enforcement in the database

`visibility.account_write_allowed(action text)` mirrors `accountWriteAllowed`:
- banned → false for every action except `appeal`;
- suspended → false for `post`, `comment`, `message`, `message_request`,
  `profile_edit`, `media_upload`.

**Restrictive policies** (`as restrictive`, ANDed with the existing permissive ones,
so no existing policy is rewritten):
- **On every client-writable table, the caller must not be banned:** `posts`,
  `comments`, `messages`, `message_requests`, `media_items`, `profiles`,
  `filter_settings`, `follows`, `blocks`, `post_likes`, `comment_likes`, `post_saves`,
  `user_mutes`, `suggestion_feedback`, `reports`, `group_members`,
  `family_space_members`, `groups`, `family_spaces`, `polls`, `poll_options`,
  `post_tags`, `post_audiences`, `conversations`, and `storage.objects` insert.
- **The caller must not be suspended:** `posts` and `comments` insert/update, `messages`
  and `message_requests` insert, `media_items` insert, `profiles` update of
  `display_name`/`bio`/`avatar_media_id` (a column-checking trigger, since RLS cannot
  see which columns changed), `post_audiences`.
- **Exempt even when banned:** `reports_insert` is guarded for banned callers only
  (suspended users may report).

**SECURITY DEFINER writers re-check `account_write_allowed`:**
- `appeal_classification` (suspended: allowed; banned: allowed only for removed media
  appeals);
- `appeal_penalty` (always allowed);
- the like/save RPCs if any.

**Read-side hiding of banned users and removed content:**
- `visibility.post_visible` and `comment_visible`: false when the author is `banned` or
  the row has `removed_at`.
- `profiles` RLS: banned profiles are hidden like `deleted` ones.
- `media_items_visible` / `media_url_permitted`: `removed` is never permitted, including
  the uploader carve-out.
- `post_stats` / `comment_stats` already filter through the predicates.
- `follower_count` and the counts exclude banned users: decide in implementation by
  calling `profile_visible`. Parity covers it.
- A banned user's own session sees nothing but `my_account_restriction`, which is what
  the app shows.

### 4.5 `visibility-policy` additions (each rule tested, SQL-mirrored, parity-tested)

- `AccountStatus` gains `banned`; `Viewer` and the author contexts gain
  `suspendedUntil`.
- `accountWriteAllowed(account, action, now) → boolean` (§4.4).
- **Changed:**
  - `canViewMedia`: the uploader carve-out excludes `removed`.
  - `canViewPost` / `canViewComment`: author banned or content removed → false.
  - `canViewProfilePhoto`: banned owner → false.
  - `resolveUploaderMediaState`: gains `removed` (uploader sees "media removed").
- **New staff rules:**
  - `reviewerTaskView(task) → ReviewerTaskView`: strips identities (User A/B), keeps
    text, context kind and group name. A Family Space becomes "private family space"
    with no name; messages become "private message". Includes `aiLevels` per mode.
  - `adminCaseView(case) → AdminCaseView`: media as chips only (no path, no thumbnail);
    the reporter as reliability numbers plus `reporterHidden: true`.
  - `canSignReviewMedia(staff, task, now)`: role, active claim, and an admin's session
    acknowledgement.
  - `canDecideReviewTask(staff, task, priorDeciders)`: two-eyes for appeals of a
    reviewer decision.
  - `canDecideAppeal(staff, action)`: a permanent ban needs `senior_admin`.
  - `ladderProposal(activeStrikes, ladder)`.
- **Parity matrix:**
  - viewer × author {active, suspended, banned}, content {live, removed};
  - uploader of removed media;
  - staff caller on app RPCs (treated as no user);
  - reviewer without claim or with an expired claim;
  - admin without and with entry acknowledgement;
  - the reviewer who decided, on an appeal;
  - admin vs senior on a permanent-ban appeal;
  - aal1 vs aal2;
  - deactivated staff.

## 5. Clients

### 5.1 `apps/moderation-console` (ADR 0021)

- **Stack:**
  - Vite + React 19.1 + React DOM, TypeScript strict, React Router. (Planned as React
    18; built on 19.1, the workspace React version shared with the mobile app.)
  - `@supabase/supabase-js` with `persistSession`; the MFA calls are `mfa.enroll`,
    `challenge` and `verify`.
  - `dir="rtl" lang="he"` on `<html>`.
- **Reuse:** `@safeplace/design-tokens` (CSS variables generated from it),
  `@safeplace/shared-types`, `@safeplace/visibility-policy` (the staff rules, for UI
  defence-in-depth).
- **Typed RPC wrappers** live in the console itself:
  `apps/moderation-console/src/api/{session,review,admin}.ts`. This is a lead decision
  of 2026-11-28; the planned `@safeplace/console-client` package was dropped. The
  mobile app never imports the console app, so staff calls never reach the phone
  bundle. The phone's account calls are in `api-client` (`account.ts`).
- **Components** are ported from `design-reference/components` (DOM already): Button,
  TextField, Checkbox, Toggle, Avatar (initials only, no avatar images in the console),
  Icon (Lucide).
- **New components:** table, lane tabs, SLA pill, blurred media frame, level picker,
  dialog, drawer, toast, stat tile, sparkline.
- **Copy** in `src/copy/*.ts` (ADR 0007 pattern); no Hebrew literals in components.
- **Routes:**
  - `/login`, `/login/mfa`, `/login/enroll`;
  - `/review`, `/review/task/:id`, `/review/history`;
  - `/admin` (dashboard, 8b; in 8a it redirects to cases), `/admin/cases`,
    `/admin/cases/:id`, `/admin/users/:id`, `/admin/audit`;
  - `/admin/enter-review` (warning);
  - 8b: `/admin/reviewers`, `/admin/classifier`, `/admin/settings`, `/admin/staff`.
  - A reviewer hitting `/admin/*` gets the "no access" screen. The server refuses anyway.
- **Media handling in the browser:**
  - fetch media only for the claimed task, via a 60-second ticket
    (`console.review_media_ticket`) and the pipeline's `GET /review/media` proxy;
    never a storage path or a signed URL (ADR 0021 amendment 2026-11-28);
  - render in a `<canvas>` or `<img>` with CSS `filter: blur(28px) grayscale(1)` until
    revealed;
  - `draggable=false`, the context menu is blocked, `Cache-Control` honoured;
  - no `localStorage` of paths;
  - the URL is revoked from memory on leave.
  - The blur is a wellbeing measure; the access control is the claim.
- **Keyboard** (review item): `0`/`1`/`2` per focused group, `Tab` between groups,
  `R` reveal, `C` colour, `Enter` submit, `S` skip, `P` prohibited. All shown in a
  shortcut legend.
- **Reduced motion:** every transition becomes opacity-only under
  `prefers-reduced-motion`.
- **Deploy:** static host (Vercel, beside the worker). Part of Phase 6a's production
  plumbing; 8a ships it runnable locally (`pnpm console`).

### 5.2 Mobile (3 surfaces + 1 state)

- **Suspension banner** at the top of the feed, while `my_account_restriction().state =
  'suspended'`: "your account is limited until {time}", with a "details" link.
- **Blocked sheet:**
  - Opened by the banner, or when the user taps post, comment or "+".
  - Shows: reason (rule name), what content triggered it (text excerpt or "image in
    post from {date}"), until when, and the appeal form (one text field, 1000
    characters).
  - After an appeal: "appeal received" state.
- **Banned screen:**
  - Replaces the whole app after sign-in when `state = 'banned'`.
  - Shows the details, the appeal form, an appeal-received state, and sign out.
- **Removed-media state** on the uploader's own post: a neutral placeholder, "the media
  was removed" (reusing the filtered-placeholder frame), via
  `resolveUploaderMediaState`. No appeal button until the Phase 7 inbox (fork 17).
  Confirm with Eli, §10.
- **Write failures** caused by enforcement map to the blocked sheet, never to a generic
  error.
- All copy lives in `copy.ts`. This is user-facing product copy, so Eli signs it off.

## 6. Screens (lab names)

**Console — sign-in (both areas)**
- `login`: email + password.
- `mfa`: 6-digit code.
- `mfaEnroll`: first sign-in; QR placeholder, secret, verify.
- `noAccess`: a reviewer on an admin URL.
- `deactivated`: the account was deactivated.

**Review area**
- `rQueue`: lane tabs with counts and SLA pills; the task table (reason, context,
  media count, age, SLA countdown, claim); "show stuck" filter; claimed-by-me strip.
- `rQueueEmpty`: no tasks in the lane.
- `rLoading`: skeleton.
- `rTask`: the item view.
  - Blurred image(s) with reveal and colour toggles.
  - Context panel: reason, text, where posted, report note.
  - Level picker (4 groups × 0/1/2, with the rubric line per level).
  - Prohibited and Skip buttons.
  - Claim timer.
  - Variants in the lab panel: reason (`ai_medium_confidence`, `ai_refusal`,
    `ai_prohibited_content`, `classification_failed`, `user_report`,
    `ai_classification_appeal`); context (public, group, family, message, profile photo,
    comment); AI-answer mode.
- `rTaskRevealed`: same, revealed and in colour.
- `rTaskGraphic`: the "possibly graphic" strip; the reveal needs a hold.
- `rTaskMulti`: a post with 3 images; one decision per image.
- `rProhibited`: dialog picking the group (sex/violence/religion) with the level-3
  definition; confirm.
- `rSkip`: dialog with 3 reasons.
- `rFeedback`: after submit in `blind_then_feedback`, "AI thought: …" compared per
  group, then auto-advance.
- `rLockExpired`: "your claim expired" banner with a re-claim button.
- `rHistory`: my decisions (time, reason, decision summary, appealed or changed).
- `rError`: failed to load the task or the media.
- `rAsAdmin`: an admin in the review area; persistent amber banner "you are in the
  media area" and an exit link.

**Admin area**
- `aEnterReview`: the warning interstitial with checkbox and confirm.
- `aCases`: lane tabs (urgent / standard / appeals / patterns) with counts; table
  (kind, subject, summary, reports-on-same-target, SLA, taken-by); filters.
- `aCasesEmpty`.
- `aCaseReport`: report case on a text post.
  - Content, the report (category, note, reporter reliability), other open reports on
    the same content.
  - Subject summary: strikes, last decisions.
  - Decision bar: Dismiss, Remove content, Penalty, Send media for review.
- `aCaseMessage`: message report; transcript with the reported message highlighted,
  "show 10 earlier".
- `aExpandReason`: reason dialog for expanding the transcript.
- `aCaseProhibited`: case from a prohibited verdict.
  - Verdict card: group, level-3 definition, reviewer (staff name), time. The image is
    a chip, never shown.
  - Same decision bar.
- `aCasePattern`: abuse pattern: the signal numbers, recent reports filed with
  outcomes, decision.
- `aCaseAppeal`: penalty appeal: original action, rule, content, the user's appeal
  text; Uphold / Reduce / Overturn. Permanent ban → "requires senior admin" state for a
  plain admin.
- `aPenalty`: penalty dialog.
  - Rule picker (ladder / direct), proposed step from active strikes, "go lower"
    requiring a reason, preview of what the user will see (the phone sheet copy).
- `aBanConfirm`: permanent-ban typed confirm.
- `aMinors`: `minors_risk` direct flow: ban, automatic legal hold, authorities record
  form (agency, date, reference, note).
- `aUser`: user page.
  - Header: display name, id, status pill, suspended-until.
  - Strikes timeline with expiries; actions and appeals.
  - Counts: reports filed, % dismissed, reports received; open cases.
  - Legal holds.
- `aAudit`: filters (actor, action, target, date); table.
- `aAuditEntry`: detail drawer with old → new for settings.
- `aError`: generic load failure.
- `aLoading`: skeleton.

**Admin area — 8b**
- `aDashboard`:
  - Tiles: urgent at-risk/breached, images queue, standard queue, appeals waiting,
    stuck tasks, worker lag.
  - Charts: queue by lane over 7 days, SLA attainment.
  - Platform counts: users, signups/day, posts/day, reports/day.
  - Cost estimate this month.
- `aReviewers`: per-reviewer table: tasks/hour, decided, skips, agreement with AI,
  changed on appeal; range picker.
- `aClassifier`:
  - Per-group rates: auto general, auto flagged, human, refusals, prohibited.
  - Escalation rate, dedupe hit rate, average latency.
  - Per-upload log table (time, media id, provider/model, verdict, confidence, band,
    resolved, latency, dedupe source). No images.
- `aSettings`: tabs: pipeline (thresholds, models, escalation, batch), review
  (AI-answer mode, claim minutes), SLA, ladder, abuse, retention. Region blur shown
  locked.
- `aSettingConfirm`: reason + confirm dialog showing old → new.
- `aStaff`: staff table (name, role, active, 2FA, last sign-in) with actions.
- `aInvite`: invite dialog showing the resulting one-time link with a copy button.

**Phone (390×844)**
- `mBanner`: feed with the suspension banner.
- `mBlockedSheet`: the sheet with details and appeal form.
- `mAppealSent`: the sheet after the appeal.
- `mBanned`: the banned screen.
- `mRemovedMedia`: own post with the removed-media placeholder.

## 7. Order of work

### Milestone 8a (closes pilot blocker 2)

1. **ADRs** via `/new-adr` (§8) first. They fix vocabulary for everything else.
2. **Data tier**, test-first in `packages/db-testing`:
   - migrations `staff_identity`, `moderation_console`, `account_enforcement`,
     `report_routing_v2`;
   - policy rules (§4.5) with unit tests, then SQL mirrors, then parity;
   - `/visibility-audit` on every changed read path (posts, comments, profiles,
     media_items_visible, storage) and on every `console.*` RPC.
3. **Pipeline touch-ups:** lane and SLA on filed tasks; dedupe keeps `removed` bytes removed; the
   `bootstrap-staff` script; `purge_removed_media`.
4. **Console RPC wrappers** (`apps/moderation-console/src/api/*`, no separate
   package, §5.1) with contract tests against PGlite through `supabase-adapter`.
5. **`apps/moderation-console`:**
   - scaffold, tokens as CSS vars, ported components, copy modules;
   - login + MFA;
   - review area (all 8a screens), then admin cases, case views, penalty, appeal,
     minors flow, user page, audit, enter-review.
6. **Mobile:** `my_account_restriction` in api-client; banner, sheet, banned screen,
   removed-media state; map enforcement errors.
7. **Verify:**
   - `pnpm typecheck && pnpm lint && pnpm test` green, output quoted;
   - pixel compare: console at 1440×900 in Chromium, phone at 390×844 on Expo web;
   - hosted migration apply needs Eli's approval and the exposed-schema setting;
   - bootstrap Eli's senior-admin account;
   - Eli runs one end-to-end pass with a test uploader account. Eli works only text
     cases; image tasks need a reviewer.

### Milestone 8b

1. `moderation.abuse_signals` + `run_abuse_signals()` + pattern cases; parity tests
   ensure nothing happens to a user automatically.
2. Dashboard RPCs (SQL aggregates only), reviewer stats, classifier health and the
   per-upload log.
3. Settings (`config_get/set`, reason + audit, region blur locked) and staff management
   (the `/staff/invite` handler, roles, deactivation).
4. Screens `aDashboard`, `aReviewers`, `aClassifier`, `aSettings`, `aSettingConfirm`,
   `aStaff`, `aInvite`. Verify as in 8a.

**Phase 5 handoff (profile, groups, Family Spaces):**
- a profile screen shows "user unavailable" for banned (and blocked) users;
- bio and avatar edits respect suspension (the guard already exists);
- avatar upload's media tasks show context "profile photo" (already modelled);
- group admins' own moderation (`04` §5.2) is a separate thing from staff moderation
  and stays out of this console.

## 8. ADRs to write (8a step 1)

| # | Title |
|---|---|
| 0020 | Staff identity and roles: separate auth accounts flagged in `app_metadata`, no profile, invite-only, TOTP required (aal2 check in SQL), three roles, deactivation |
| 0021 | Moderation console stack and the media lock: Vite + React DOM SPA; `console` RPC schema; no table grants; signed media only under an active claim; admin entry acknowledgement per session; blur as wellbeing, not access control |
| 0022 | Media tasks vs conduct cases: reviewers classify, admins judge; anonymized reviewer view; two-eyes for reviewers only (relaxes `appeal_different_moderator`); report routing table |
| 0023 | Strikes ladder and enforcement: expiring strikes, proposals, direct track, derived suspension (`suspended_until`), `banned` status, restrictive RLS write guards, read-side hiding |
| 0024 | Removed media, legal hold, authorities records: `removed` lifecycle value, 90-day hold, purge, offline authorities reporting |
| 0025 | Dedupe override propagation: a reviewer decision applies to every SHA-256 copy; closes backlog §K |

Docs to update in 8a:
- `moderation-pipeline.md` §4–7;
- `visibility-model.md`: a new §4b "Staff access" (the explicit exception
  `apps/moderation-console/README.md` asked for);
- `data-model.md` (Phase 8 notes);
- `content-categories.md` §2 (who removes level 3);
- the backlog (§K items closed or re-pointed);
- the legal tracker (§9).

## 9. Legal and product flags

**Legal tracker (🔴 stays 🔴; this is engineering, not sign-off):**
- **Touched:**
  - #9 moderation policy;
  - #21 staff structure (a hired team views images; the blur and reveal log are our
    mitigations; wellbeing is still HR/legal);
  - #27 level-3 removal basis;
  - #7 automated scanning (humans now see flagged media; reveal log).
- **New items to add:**
  - **#29** retention of removed media (90 days) and legal holds;
  - **#30** reporting to authorities: procedure, which agency, what is preserved, and
    who decides;
  - **#31** audit log retention (2 years placeholder) and staff-activity logging
    (reveals, sign-ins) as employee monitoring;
  - **#32** suspension and ban: hiding a banned user's content, appeal rights, and the
    ToS basis for each rule in the catalogue.
- **Before production:** penalties (#9, #27, #32), the authorities flow (#30) and the
  hired team (#21) must be 🟢.

**Product clarifications for Eli** (the spec is not edited; add a note to the spec when
Eli confirms the wording):
- `07` §5.1: a missed women image is not an offense (fork 14). The ladder's example
  list should drop "content with women that passed the AI" or narrow it to deliberate
  evasion.
- `07` §6.3: "a different moderator" applies to reviewers' media decisions; admin
  decisions may be re-decided by any admin; a permanent ban needs a senior admin
  (fork 7).
- `07` §5.3: decisions reach users through the Phase 7 inbox; until then, only the
  blocked surfaces (fork 17).
- `07` §6.2: "evidence (screenshots)" in an appeal is **not** built. Screenshots are
  media: they would need the pipeline, and an admin could not view them. 8a appeals are
  text only. See §10.

## 10. Questions answered by Eli (2026-11-22)

1. **Grouped reports:** yes. The case view shows "N other open reports on this content"
   and a checkbox decides them together. A human still decides; nothing is automatic.
2. **Appeal evidence:** text only, at most 1000 characters. No attachments.
3. **Removed media on the uploader's own post:** a neutral "the media was removed"
   placeholder (lab `mRemovedMedia`). No appeal button until the Phase 7 inbox.
4. **Rule names:** the lab's Hebrew drafts are accepted. They live in a copy module
   (`moderation.rules.name_he` seeded from it).
5. **Suspended users:** may join groups and accept Family Space invites. Only content
   creation is blocked.
6. **Second admin:** not a pilot prerequisite. Recorded risk: with one admin, an urgent
   1-hour case at night waits for him.
7. **SLA clocks pause on Shabbat and Yom Tov** (all lanes, urgent included; urgent items
   still sort first).
   - Data: `moderation.sla_pauses(id, starts_at, ends_at, label)`, entered by a senior
     admin (8b settings, SLA tab; 8a seeds the next 12 months from a script using fixed
     Jerusalem candle-lighting and havdalah times).
   - `moderation.sla_due(created_at, minutes)` adds working minutes, skipping pause
     windows; it sets `sla_due_at` at creation.
   - "At risk" and "late" are computed with the same skipping.
   - Not in the locked lab: the pause-calendar list on the SLA settings tab (8b). Mock
     it in the lab and get Eli's OK before building it.
8. **`console` schema:** yes. Eli adds `console` to the hosted API's exposed schemas
   when 8a is applied.
9. **Reporter identity:** any admin may reveal it, with a written reason, and the reveal
   is audit-logged.

Hired team sizing and shifts are still open (HR, legal #21). They don't block
engineering.

## Progress log

### 2026-11-14 — planning session

- Grounded on spec 07, master §3–4.4, `09` §3.5/§6, the architecture docs, ADRs
  0004/0009/0011/0018/0019, backlog §K, the legal tracker and the moderation
  migrations.
- 27 forks settled with Eli (§2). Design approved in three sections.
- Lab built: `docs/design/phase-8-admin/admin-lab.html`, 48 screens (43 console,
  5 phone).
  - Every screen was rendered with `?bare=1&screen=<name>` and checked by eye. No
    unknown screens; layout bugs found were fixed.
  - **How to render it here:** Playwright's Chromium in WSL fails with `libnspr4.so:
    cannot open shared object file` (missing system libraries; needs sudo).
  - **Workaround:** Windows Edge headless works:
    `msedge.exe --headless=new --window-size=1440,900 --screenshot=<win path>
    "file://wsl.localhost/...admin-lab.html?bare=1&screen=<name>"`.
  - Phone screens use 390×844.
- Waiting for Eli's review and lock of the lab (Q1–Q5) and his answers to §10.

### 2026-11-22 — lab locked, §10 answered, 8a starts

- **Lab:** Eli approved as-is. The 48 reference PNGs were exported with Edge headless
  (1440×900 console, 390×844 phone, reduced motion forced).
- **§10:** all nine answered. The Shabbat/Yom Tov SLA pause was added.
- **Next design phase (Eli):** personal area (05) + content-filter settings with double
  confirm + block list + sign out + privacy basics. It closes pilot blocker 1 and the
  Phase 5 handoff items above.
  - Groups, Family Spaces, gender change and account deletion stay later.
  - Production plumbing becomes its own short non-design step before the pilot.
- `phase-8-admin` docs fast-forwarded into `main` with Eli's approval.

### 2026-11-28 — 8a in progress (resume point)

Execution follows `docs/plans/phase-8a-tasks.md` with subagent-driven development: one
implementer per task, then review.

**Done and pushed:**

| Task | Commit(s) | Result |
|---|---|---|
| 0 | `659d17b` | ADRs 0020–0025; legal #29–32; backlog |
| 1–2 | `59825ec`, `de99611` | visibility-policy (167 tests) |
| 3–5 | `caf9e6f`, `e1b1615`, `b369153`, `df108b9` | staff identity, enforcement, follow-ups |
| 6 | `b65d68a` | moderation tables, routing v2, SLA with pauses, audit log, purges |

**Tests:** db-testing 648; the whole workspace is green.

**Security review of tasks 3–5:** 1 high, 6 medium, 7 low. No escalation to staff, and
no user can clear their own penalty. All findings are queued as **Task 6b** in the task
plan, together with Task 6's two concerns. Do 6b next, then Tasks 7–16.

**Claude's calls to confirm with Eli in the final report:**
- a banned sender's messages are hidden;
- a suspended user cannot *create* a group or Family Space;
- conduct cases keep a text snapshot of deleted content during the hold;
- a `dangerous_content` report on a user goes to the urgent lane.

### 2026-11-30 — 8a built (code complete; hosted apply waits for Eli)

Tasks 6b–16 ran as parallel tracks, each in its own worktree. Every track got an
independent review (security reviews for the SQL), its fixes, then a merge into
`phase-8-admin`.

| Track | Merge | What |
|---|---|---|
| 9 | `6a20c16` | `bootstrap-staff`, `seed-sla-pauses`, `moderation.staff_upsert_member` (100450) |
| 15 | `4b98f1e` | phone: suspension banner, blocked sheet, banned screen, removed-media placeholder |
| 11–12 | `c18e645` | console scaffold, Shell, components, login / MFA / enroll / deactivated / no access |
| 6b | `c70ae43`, `cfec349` | hardening (100350) + review follow-ups (100360) |
| 7 | `1208ffd` | review API (100400), `console.me()`, review media ticket + worker proxy |
| 13 | `8cea57c`, `f3cbbfa`, `ce09bfe` | review screens + review fixes |
| 8 | `7937ed3`, `de4c42b`, `05d058f` | admin API (100500), penalty appeals, security fixes, lab data gaps |
| 14 | `9135e6b`, `05d058f` | admin screens + review fixes |
| 16 | `30c2711`, `72155e9` | architecture docs, console README, visibility audit fixes (100600) |
| invite | `3f03f37` | `/login/set-password` from the invite link; recovery link for unfinished onboarding |
| 10 | `5d13171`, `a98b01d` | contract tests of the console wrappers against PGlite |

**Verification (2026-11-30, `pnpm turbo run typecheck lint test --force`):** 27/27 tasks.
db-testing 890, visibility-policy 199, moderation-pipeline 133, console 71, mobile 95,
ui 150, api-client 43 (+3 live-Supabase skipped), design-tokens 11. One old lint warning
in mobile (`fetchPost` unused).

**Pixel check:** every console and phone screen was screenshotted with Edge headless
(WSL Playwright lacks libnspr4) against `reference/*.png` by its track. Remaining
differences are sample data, live clock values, and three lab slips where the build is
right (rTaskMulti save enabled with 3/4 levels; rFeedback colour vs its "שחור-לבן"
stamp; rLockExpired showing media after the lapse). The lab weekday was fixed
(`a571c1a`); `mBanner`, `mBlockedSheet`, `mAppealSent` PNGs still show the old weekday
until re-rendered.

**Decisions made during the build (lead calls; changeable):**
- `console.me()` session probe (not in §4.2).
- Review tasks stay one per media item but are grouped by parent content in the
  queue and claimed together (the lab's rTaskMulti).
- **Review media never exposes a path or signed URL**: storage paths begin with the
  uploader's uuid, so a reviewer could resolve the name. A 60 s ticket is redeemed by
  the worker's `GET /review/media` (ADR 0021 amendment).
- A restored prohibited image never voids a penalty by itself: it opens a
  system `penalty_appeal` case for an admin (ban → senior). An earlier version let a
  reviewer lift a ban.
- A user's delete of content under a legal hold is a silent soft-delete
  (`deleted_by_owner_at`); the hold is never disclosed. Retained media is detached,
  never deleted outside the purge.
- Removed media changes only through the uploader's appeal.
- No `@safeplace/console-client` package: wrappers live in
  `apps/moderation-console/src/api` (Task 10 rewritten).
- React 19.1 (mobile's version), not 18.
- Remove-content offers the ladder rules plus dangerous misinformation only.
- Signed media URL default TTL 3600 s → 300 s.

**Hosted steps for Eli (nothing applied yet):**
1. Approve and apply migrations `20261122100000`…`20261122100600`.
2. API settings → exposed schemas: add `console` (and `moderation` if not already).
3. Auth → URL Configuration → Redirect URLs: add `<console-url>/login/set-password`.
   Optional: minimum password length 12.
4. Worker env: `REVIEW_CONSOLE_ORIGIN=<console-url>`; console env:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_REVIEW_MEDIA_URL`.
5. `CONSOLE_URL=<console-url> pnpm --filter @safeplace/moderation-pipeline bootstrap-staff <email> senior_admin "<name>"`,
   open the link (valid ~1 h), set a password, enrol 2FA. Re-run for a fresh link if
   onboarding was interrupted.
6. `seed-sla-pauses` once (then yearly).

**Open questions for Eli:**
- *Product rules:*
  1. SLA pause: hebcal Jerusalem defaults (candles 40 min before sunset, havdalah 8.5°);
     days = Shabbat, Rosh Hashana ×2, Yom Kippur, Sukkot I, Shmini Atzeret, Pesach I+VII, Shavuot.
  2. Reviewers see no private-message text and no reporter note on message tasks
     (fork 10 named only posts and comments). Keep?
  3. Reduce: strike carries over, suspension counts from the original decision. Reduce
     goes one step down. A reduced action shows as "upheld" and can't be re-appealed.
  4. Typed-name confirm only for a ladder-reached ban — also for direct bans?
  5. `dangerous_misinformation`: warning, 24 h or 7 d?
  6. Admins see the text of messages deleted for everyone in case context?
  7. Restored image → admins re-judge the penalty (no auto-void). Confirm.
  8. Owner deletes under a legal hold (content or user hold) are silently kept.
     A post-level hold also keeps the post. Confirm.
  9. Claude's earlier calls: a banned sender's messages are hidden; a suspended user
     can't create a group or Family Space; cases keep a text snapshot; a
     dangerous_content report on a user is urgent.
- *Screens:*
  10. All copy marked "Not in the lab" in `apps/moderation-console/src/copy/*` and
      `apps/mobile/src/screens/restriction/copy.ts` needs sign-off.
  11. Blocked sheet while an appeal is pending: details too, or only "appeal received"?
      Banned screen after appeal: "ההגבלה נשארת בתוקף" reads oddly for a ban.
  12. 8b nav items: shown as placeholders (as the lab) or hidden until 8b?
  13. Message tasks show "אין טקסט" — better "text hidden"? Comment context label is
      always "תגובה לפוסט ציבורי". No AI feedback after a prohibited verdict. Hold-to-reveal 1 s.
  14. aUser "new case" has no specified RPC (left out). Notes only on a taken case.
  15. The admin lab's feed app bar has a search icon the locked Phase 4 feed lacks
      (treated as a lab slip).

**Known limits:**
- Account / group / Family Space deletion (not built) must detach held content first.
- No senior-admin notification on an authorities record until 8b.
- Mobile images: with the 300 s URL lifetime, a feed held over 5 minutes shows broken
  images until refresh — add an `onError` re-sign in Phase 5a.
- Nothing has run against a real Supabase project; staff auth/MFA and the invite link
  are fixture-tested only.

### 2026-11-30 — Eli's answers to the 8a questions (applied in `4ae420d`)

- **Hosted:** 8a's 12 migrations applied by the Phase 5a session (Eli's approval); `20261130110000_phase8_eli_answers` applied by this session. `moderation.sla_pauses` seeded: 55 windows, next 12 months.
- **SLA pauses:** hebcal Jerusalem defaults; days as built.
- **Staff account:** Eli chose a separate email for the senior-admin staff login (kept out of the repo).
- **Reviewers:** message text and the reporter note stay hidden on message tasks; the screen says the text is hidden. Comment labels name where the post is. Hold-to-reveal stays 1 s.
- **Penalties:** reduce as built (strike carries over, time served, one step down, no second appeal). **Every** permanent ban needs the typed-name confirm (changed). Dangerous misinformation: warning, 24 h or 7 d.
- **Admins** do not see the text of unsent messages (changed).
- **Confirmed:** restored image → admin re-judges the penalty; legal hold → the user's delete looks done, content kept; Claude's four earlier calls.
- **Screens:** blocked sheet keeps the penalty details under "appeal received" (changed); banned screen after a turned-down appeal says "הערעור נדחה" (changed); 8b menu hidden until 8b (changed); "new case" button waits for 8b; all not-in-lab copy accepted as written.
- **Defaults kept (not asked):** no AI feedback after a prohibited verdict; an upheld appeal shows "—" in review history; notes only on a taken case; queue/history list a comment as "תגובה" (the task page names the place). Three lab PNGs still show the old weekday. The mobile image re-sign gap is fixed (`b171cd4`).

**Eli's remaining steps:** exposed schemas include `console` and `moderation`; Auth Redirect URLs add `http://localhost:5173/login/set-password` (and the deployed console URL later); run `bootstrap-staff` with the service-role key; remove the plaintext password comment from `apps/mobile/.env.local` and rotate it; merge `phase-8-admin`.
