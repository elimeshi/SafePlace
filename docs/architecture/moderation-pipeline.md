# Moderation Pipeline

> Derived from `docs/product/07-moderation-spec.md` and `00-master-spec.md` §4.4.

## 1. Three layers, not one

The product spec is explicit that no automated filter is perfect — the
system is designed around layered defense, not a single point of truth
(`07-moderation-spec.md` §1.2):

1. **AI classification** at upload time (this document, §2–3).
2. **User reporting**, which always routes to a human, never auto-removes
   content (§5).
3. **Human moderation**, performed only by paid Safe-Place staff — never
   community volunteers or group admins (§4, §6–7).

## 2. Upload flow (async, non-blocking)

```
 upload media
      │
      ▼
 store original (private, unprocessed)
      │
      ▼
 enqueue classification job  ──────► uploader sees post immediately
      │                              (optimistic UI; media shows as
      │                              "processing" if classification
      ▼                              hasn't completed yet)
 vision model scores probability
 that the content contains women
      │
      ├── low confidence ──────► tag = general, auto-approved
      │
      ├── medium confidence ───► tag = pending_review, frozen,
      │                          routed to human moderator queue,
      │                          uploader sees "content under review"
      │
      └── high confidence ─────► tag = contains_women, auto-flagged;
                                  if uploader is male, show the neutral
                                  notice (§3 below) — upload is NOT blocked
```

Never make the classification call synchronous in the publish request path.
The product spec is explicit that upload must never be blocked outright
(master spec §3.5) — the user is informed and chooses whether to proceed,
not prevented from posting.

**While a job is in flight the media is withheld from everyone but the
uploader.** "Processing" is an uploader-facing state, not a licence to serve
the original to other viewers: because classification is async, an item that
has not been scored is an item nothing is known about, and serving it would
show a filtered viewer exactly what the filter exists to withhold. Other
viewers see the post with the media in a processing placeholder until the
worker writes a resolved classification. See `visibility-model.md` §3 and
migration `20260922000001_unclassified_fail_closed.sql`.

## 3. The uploader notice (male uploader, content classified as containing women)

Exact required copy (master spec §3.5, §4.4.2) — do not rephrase this as a
judgment or a block:

> "Women were identified in the media you uploaded. As a result, many users
> on the network will not be able to see this media in your current post.
> Confirm / Go back."

This is shown **before** publish completes, as a confirm/cancel choice, not
as a post-hoc notification. It is neutral and factual — never moralizing,
never phrased as "your content was rejected."

## 3a. Region blur (ADR 0012 — built, switched off)

When an item is flagged, the pipeline can optionally produce a second object
with the women in the frame obscured, and serve that to viewers the filter
applies to instead of withholding the image entirely. A woman incidental to a
street photograph then costs the obscured region rather than the photograph.

The sequencing is what makes it safe, because blurring regions fails OPEN
where withholding fails closed — a missed figure leaves a viewer looking at an
image they believe was filtered:

```
 flagged ─► localize ─► pad boxes ─► too much coverage? ─► give up, withhold
                                          │
                                          ▼
                              redact server-side, irreversibly
                                          │
                                          ▼
                        RE-CLASSIFY the redacted output
                          ├─ confident "no woman" ─► store + serve it
                          └─ anything else ────────► discard, withhold
```

Every uncertainty falls back to withholding: an incomplete set of boxes, an
unreadable answer, a truncated generation, a failed redaction, a re-check that
is merely unsure. The feature is gated on
`moderation.pipeline_config.region_blur_enabled`, default false — see ADR 0012
for why the switch is a product decision rather than an engineering one.

## 4. Human review of media (Phase 8a)

Built in migrations `20261122100300_moderation_console` and
`20261122100400_console_review_api` (ADRs 0021, 0022, 0025). Staff do two kinds
of work, in two tables:

| | Media task | Conduct case (§6) |
|---|---|---|
| Table | `moderation.review_queue` | `moderation.conduct_cases` |
| Question | what levels does this image have? | did this person break a rule, and what follows? |
| Decided by | a reviewer (an admin may act as one after the entry warning) | an admin; a permanent-ban appeal needs a senior admin |
| Sees media | yes, blurred until revealed | never: chips only |
| Sees people | no: "User A/B" | yes |

Staff reach both only through the `console.*` RPCs. What each role may read is
`visibility-model.md` §4b.

### 4.1 Where tasks come from

One task per media item. `moderation.review_reason`: `ai_medium_confidence`,
`ai_refusal`, `ai_prohibited_content` (a level-3 answer), `classification_failed`,
`ai_classification_appeal`, `user_report` (§5) and `admin_request` (an admin's
"send media for review", §6.2).

### 4.2 Lanes and SLA

| Lane | Default | Contents |
|---|---|---|
| `urgent` | 1h | `ai_prohibited_content` / `ai_refusal` tasks; every `dangerous_content` report (task and case) |
| `images` | 4h | every other media task, including appeals and "send for review" (an admin may mark it urgent) |
| `standard` | 24h | report, `prohibited_media` and `abuse_pattern` cases |
| `appeals` | 72h | `penalty_appeal` cases |

- The `fill_lane_and_sla` BEFORE INSERT trigger fills `lane` and `sla_due_at` when
  the inserter leaves them null, so the pipeline writers did not change.
- `sla_due_at = moderation.sla_due(created_at, minutes)`: working minutes that
  skip the windows in `moderation.sla_pauses` (Shabbat and Yom Tov, urgent
  included). An item created inside a pause starts its clock at the pause end.
  SQL mirror of `slaDue`.
- The deadline is set once and not recomputed when the config changes. "At risk"
  is 75% of the window (`slaState`).
- Lists sort urgent first, then by deadline.
- The windows are seeded for the next 12 months by
  `services/moderation-pipeline/scripts/seed-sla-pauses.ts` (Jerusalem
  candle-lighting to havdalah, `@hebcal/core`). Editing them is 8b settings.
- Every time and threshold lives in the one-row `moderation.moderation_config`.

### 4.3 Claim, work, skip

- **Grouped by parent content.** `console.review_list` returns one row per post,
  comment or message (a profile photo is its own group) with no text and no
  media. The row's lane and reason come from the group's most urgent task.
- **Claims.** `console.review_claim` takes every sibling task the caller may take,
  with one expiry (`claim_minutes`, 10). A claim is derived from `claimed_until`
  (claimable when it is null or past), so no sweeper runs.
  `console.review_release` gives the claim back.
- **Item view.** `console.review_get` needs the caller's active claim. It returns
  the anonymized view (`reviewerTaskView`), the siblings ("image 2 of 3") and the
  media ids, never a path. `aiLevels` is included only when `ai_answer_mode` is
  `shown`.
- **Media.** See §4.6.
- **Skip.** `console.review_skip(task, reason)` takes `need_other_opinion`,
  `personal_conflict` or `cannot_view`. It returns the task to the pool and hides
  it from that reviewer. After 2 skips the generated column `stuck` is true. A
  stuck task stays claimable.
- **History.** `console.review_my_history` returns the caller's own decisions and
  skips, with the appeal outcome on each.

### 4.4 Decide

`console.review_decide(task, decision)` takes one of:
- `{levels:{sex,violence,religion,addictions}}`, each 0–2. The item becomes
  `contains_women` when `sex >= 1`, `general` otherwise;
- `{prohibited: 'sex'|'violence'|'religion'}`. The item becomes `removed`.
  `addictions` has no level 3.

Effects:

- **Propagation (fork 19, ADR 0025).** The verdict is written to the item and to
  every SHA-256-identical copy (`moderation.media_sha_set`).
  - Each touched item gets one `moderation.media_decisions` row with
    `previous_classification` and `previous_levels`. Copies also carry
    `propagated_from`.
  - The copies' open tasks are closed (`resolution = 'propagated'`), except open
    classification appeals, which wait for their own reviewer.
  - Rows are locked in a fixed order, so overlapping sets serialise rather than
    deadlock.
- **Removed is sticky.**
  - A `removed` copy stays removed.
  - A removed item changes only through the uploader's appeal. On that path the
    whole set, removed copies included, is re-decided.
- **Prohibited.** It removes every copy. It opens one `prohibited_media` conduct
  case, for the uploader of the decided task only, and only when the item was not
  already removed. An upheld appeal therefore opens no second case.
- **AI feedback.** The response carries `ai_levels` when the mode is
  `blind_then_feedback`.
- **Missed women is not an offense (fork 14).** Re-levelling `sex` 0 → 1
  re-filters the image and records nothing against the uploader.

### 4.5 Two pairs of eyes

This applies to reviewers only (fork 7).

- `moderation.review_is_prior_decider` treats the SHA-256 set as one image. A
  reviewer who decided any copy is refused:
  - every classification appeal in the set;
  - every task in the set once an appeal was filed there after their decision.
- The rule is enforced at claim and at decide. Mirror of `canDecideReviewTask`.
- One reviewer is enough for a prohibited verdict (fork 11). The uploader's appeal
  is the second look.

### 4.6 Review media: ticket and proxy

This is the ADR 0021 amendment of 2026-11-28. Reviewers never receive a storage
path, which names the uploader, or a signed URL, which is a bearer link.

1. `console.review_media_ticket(task, media)` needs an active claim on that
   media's task (same parent).
   - It inserts a row in `moderation.review_media_tickets` that expires after 60
     seconds.
   - It writes a `review.media_open` audit row.
   - Expired tickets are purged when new ones are issued.
2. The pipeline service serves `GET /review/media?ticket=<id>`
   (`services/moderation-pipeline/src/review-media.ts`, routed in `handler.ts`).
   - It calls `moderation.redeem_review_media_ticket` with the service role. That
     function returns the object only while the ticket is unexpired, the holder is
     active staff, and the holder still holds the claim. An admin also needs that
     session's review entry.
   - It streams the bytes with `Cache-Control: no-store, private`,
     `Content-Disposition: inline`, `nosniff` and a sandbox CSP.
   - Only raster image and video types keep their content type. Anything else is
     served as `application/octet-stream`.
   - Every failure is a bare 404, and no path appears in any header or log.
   - CORS is granted only to `REVIEW_CONSOLE_ORIGIN`.
3. `console.review_log_reveal(task, media, 'reveal'|'colour')` logs the un-blur.
   It is best-effort telemetry: the blur is a wellbeing measure, and the claim is
   the access control.

### 4.7 Dedupe

ADR 0019 copies verdicts by SHA-256. Since Phase 8a,
`moderation.find_resolved_by_hash` also matches `removed` sources and prefers
them (fail closed).

- A re-upload of removed bytes lands `removed` at once, with no model call.
- `complete_classification_job` records a `media_decisions` row for the copy,
  propagated from the source's latest decision. The purge clock and an overturn
  therefore treat the copy as one the decision touched.
- No conduct case is opened for the copy.

### 4.8 Classification appeals

`public.appeal_classification(media, note)` lets the uploader appeal
`contains_women`, `pending_review` or `removed` media.

- A banned uploader may appeal a removal only.
- There is one appeal per (item, appellant, appealed decision).
  `classification_appeals.decision_id` holds the item's latest `media_decisions`
  row when the appeal is filed; it is null for an AI decision. Re-appealing the
  same decision returns the existing appeal.
- The appeal files an `ai_classification_appeal` task in lane `images`, decided by
  a different reviewer (§4.5).
- The decision marks the appeal `upheld` or `overturned`.
- A removal overturned this way does not lift any penalty (§7.3).

## 5. Reporting

Any user can report any post, comment, message or user. A report **never**
auto-removes content: it always reaches a human (`07-moderation-spec.md` §3.1).
There is no report-count threshold for takedown, so a coordinated campaign cannot
silence anyone.

`moderation.enqueue_report_for_review` (latest body in
`20261122100350_enforcement_hardening`) routes each report. "Has media" means
the target's own media that is resolved (`general` / `contains_women`):

| Category | Target has media? | Creates |
|---|---|---|
| `contains_women` | yes | one media task per item, lane `images`; no conduct case (fork 14) |
| `contains_women` | no | conduct case, lane `standard` |
| `dangerous_content` | yes | media tasks and a conduct case, both lane `urgent` |
| `dangerous_content` | no (including a user target) | conduct case, lane `urgent` |
| `harassment`, `spam`, `misinformation`, `other` | any | conduct case, lane `standard` |
| any other category, target `user` | n/a | conduct case, lane `standard` |

- **One report is one case.** Collapsing reports would turn volume into a signal.
  The case view lists the other open reports on the same target
  (`sibling_reports`). The admin may decide them together (`also_resolve`), which
  is always a human choice.
- **Snapshot.** A case stores a text snapshot of its content at creation
  (`content_snapshot`; no media), so deleting the post does not erase the case.
- **The reporter** is never told the outcome. Admins see the reporter as
  reliability numbers until a logged, reasoned reveal (§6.1).
- **Abuse patterns** (8b) will flag reporters whose reports are mostly dismissed.
  They never act on anyone automatically.

## 6. Conduct cases and the enforcement ladder

Built in `20261122100500_console_admin_api` (ADRs 0022, 0023).

### 6.1 Cases

- **Kinds:** `report`, `prohibited_media`, `abuse_pattern` (8b), `penalty_appeal`.
- **Statuses:** `pending → in_review → resolved`.
- **Taking a case.** `console.case_take` locks it for `case_lock_minutes` (30),
  derived from `taken_until`. Every decision needs the caller's live take.
- **Read paths:**
  - `console.cases_list`: no text and no media in the list;
  - `console.case_get`: content text, media chips, report data, reporter
    numbers, the subject's ladder state, sibling reports;
  - `console.case_message_context`: the reported message plus the 5 before it.
    Each further 10 needs a reason. The other party has no message id;
  - `console.case_reveal_reporter`: needs a reason;
  - `console.user_get` and `console.user_search`.

### 6.2 Decisions

`console.case_decide(case, decision)` takes one of these types:

- `dismiss`.
- `false_report`: dismisses the case and opens a `report` case against the
  reporter (`report_category = 'false_reporting'`). No strike is recorded
  automatically, and the implied reveal is audit-logged.
- `remove_content`: sets `removed_at` on the post, comment or message and records
  a `content_removed` action.
- `ladder`, on a ladder-track rule:
  - the proposal is `ladder[min(active_strikes, len-1)]`, so the top step
    repeats. Mirror of `ladderProposal`;
  - active strikes are actions with `strike_expires_at > now()` that were not
    overturned;
  - a lower step needs a reason, and a higher step is refused;
  - a permanent ban needs the subject's display name typed exactly;
  - the decision records one strike that expires after `strike_days` (90).
- `direct`, on a direct-track rule:
  - `minors_risk`: permanent ban, an authorities record (required), and a legal
    hold on the prohibited item and the content, or on the account when there is
    neither;
  - `physical_threat`: permanent ban;
  - `severe_harassment`: 7-day suspension or ban;
  - `dangerous_misinformation`: content removal plus a warning or a suspension;
  - no strike is recorded unless `counts_as_strike` is set.
- `send_media`: files `admin_request` tasks (lane `images`, or `urgent`) for the
  case's classified media. The case returns to the list as "waiting for review".

Rules live in `moderation.rules`. One `prohibited_media` key covers all three
groups; the group is on `media_decisions.prohibited_group`.

### 6.3 Penalty state

- **Derived from the actions.** `moderation.refresh_account_penalty` recomputes the
  profile after every action:
  - `account_status = 'banned'` while a non-overturned `permanent_ban` action
    exists;
  - `profiles.suspended_until` is the latest end of a non-overturned suspension.
- **No expiry job.** A suspension is `suspended_until > now()`.
- **Overturns are exact.** An overturn lifts what its own action caused and
  nothing else.
- **Enforcement in the app** (write guards, read-side hiding) is
  `visibility-model.md` §4b.

### 6.4 What the user is told

- The phone reads only `public.my_account_restriction()`. It returns the state,
  `until`, the rule, the action and a content excerpt, never the admin's free
  text: `moderation_actions.reason` is not readable by `authenticated`.
- Until the Phase 7 inbox exists, a user hears about a decision only where it
  blocks them: the suspension banner, the blocked sheet and the banned screen.
  Warnings and removals are silent (fork 17).

## 7. Appeals

Every decision is appealable, but "a different moderator" (`07` §6.3) applies to
reviewers only (fork 7).

### 7.1 Classification appeals

These are media decisions, covered in §4.8. A different reviewer decides them.

### 7.2 Penalty appeals

`public.appeal_penalty(action, note)` files a penalty appeal.

- The note is text only, 1–1000 characters, with no attachments (§10 q2).
- There is one appeal per action.
- It is allowed while suspended or banned.
- It opens a `penalty_appeal` case in lane `appeals`.

`console.appeal_decide(case, outcome, reduced_to?, note?)` decides it. Any admin
may, including the original decider. A permanent ban needs a `senior_admin`
(mirror of `canDecideAppeal`). The outcomes:

- **Uphold.** Nothing changes.
- **Reduce.** A new action at a lower penalty is recorded.
  - It is counted from the original decision time, and the strike carries over.
  - It is marked `upheld` and cannot be appealed again.
  - The original action becomes `overturned` with `reduced_to_action_id`.
- **Overturn.** `moderation.void_action` voids the strike and restores removed
  text, unless another standing action also removed it. It then recomputes the
  penalty state.

An overturn never restores removed media. Media comes back only through a
classification appeal.

### 7.3 Restoring media on appeal

A reviewer cannot lift a penalty. When a classification appeal restores a removed
item (`removed` → levels), the trigger `moderation.review_on_media_restore` puts
the penalty back in front of an admin. It voids nothing and closes nothing:

- each standing action of that item's `prohibited_media` case gets a
  system-initiated `penalty_appeal` case (`pattern.media_restored`);
- an appeal already pending, or a prohibited case still undecided, is flagged
  instead.

The admin then decides the case with `appeal_decide`. A ban still needs a senior
admin.

## 7a. Retention, legal holds and the audit log

ADR 0024. Built in `20261122100300`, `20261122100350_enforcement_hardening` and
`20261122100360_hardening_followups`. Legal items #29–#31.

### Removed media

- Hidden from everyone. The uploader keeps the row so the app can show "the media
  was removed"; its bytes are never served.
- The bytes are kept for `removed_media_hold_days` (90), counted from the item's
  latest decision.
- `moderation.purge_removed_media()` then runs daily (pg_cron when present). It
  deletes the row, and the orphan queue removes the object.

### Legal holds

- A row in `moderation.legal_holds` has exactly one target: media, post, comment,
  message or user.
- A hold freezes deletion of its target. A user hold also covers that user's media
  and content.
- `console.legal_hold_set` (admin) and `console.legal_hold_release` (senior admin,
  with a reason). `minors_risk` sets holds automatically.
- A hold is never disclosed to its subject.

### Deletion while retained

A user's delete never fails because of retention, and never destroys evidence:

- **Removed or held media.** A client delete detaches the row silently: parent
  null, `detached_at` set (`moderation.guard_media_delete`). Deleting the parent
  post, comment or message detaches it first (`moderation.detach_retained_media`).
  - A detached row is invisible in the app (`media_items_attached`).
  - The owner cannot delete its storage object (`media_objects_retained`).
  - Any other delete outside the purge raises.
- **Held posts, comments and messages.** A post, comment or message that a hold
  covers is kept when its owner deletes it (`moderation.keep_held_content`).
  - The row gets `deleted_by_owner_at`.
  - It is gone for everyone in the app, its author included.
  - Staff still read it through the console.
- **Cascades.** A cascade that would reach held content from a flow not built yet
  raises: account deletion, and group or Family Space deletion. Those flows must
  detach or soft-delete held content first.

### The purge

On each run the purge:

1. deletes owner-deleted content that no unreleased hold covers;
2. deletes detached media that is not `removed`, once unheld;
3. deletes removed media past the hold window and unheld;
4. clears `conduct_cases.content_snapshot` on cases resolved longer ago than the
   hold, unless a hold covers them.

### Authorities

- Records are offline. `console.authority_report_record` (or the `minors_risk`
  decision) writes agency, date and reference to `moderation.authority_reports`.
- The console sends nothing outside.
- The senior-admin notification is part of the 8b dashboard.

### Audit log

- `moderation.audit_log` is append-only.
  - Rows are inserted only through `moderation.audit(...)`, which every
    `console.*` function calls.
  - Triggers raise on update, delete and truncate.
- `moderation.purge_audit_log()` runs monthly. It keeps `audit_retention_days`
  (730, a placeholder) and logs its own run.
- `console.audit_list` reads it, scoped by role:
  - a senior admin reads everything;
  - an admin reads conduct entries plus their own;
  - a reviewer reads only their own.

## 8. What this means for the codebase

- `services/moderation-pipeline` owns the classification job queue, the
  three-tier decision logic, and the moderator-facing API. It does **not**
  own visibility enforcement for already-classified content — that's
  `packages/visibility-policy`'s job (see `visibility-model.md`).
- A media row's lifecycle state (`unclassified` → `general` /
  `pending_review` → `contains_women`, plus `removed` since Phase 8a) is the
  single field that `visibility-policy` reads. Don't let UI code read raw model confidence
  scores directly — always go through the resolved classification state.
- Confidence thresholds are configuration, not constants baked into model
  code — they will be tuned post-MVP based on real false-positive /
  false-negative data (`07-moderation-spec.md` §2.1).

## 9. Multi-group classification (ADR 0018)

The women axis above is now the `sex` group of four. Every statement in §2
about bands and queues holds per group; see `content-categories.md` for the
ladders, the prohibited level, the dedupe step (ADR 0019) and the escalation
tier. The lifecycle enum is unchanged; levels sit beside it.
