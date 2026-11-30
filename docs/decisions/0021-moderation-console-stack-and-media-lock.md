# 0021 — Moderation Console Stack and the Media Lock

## Status

Accepted (2026-11-22). Records Phase 8 forks 1, 3, 4 and 8
(`docs/plans/phase-8-admin-portal.md` §2) and §10 question 8.

## Context

Phase 8 needs an internal tool for two groups: a hired team that classifies
images, and admins who judge people. Reviewers must never reach the admin
area (fork 1). The tool is used at a desk, for long sessions (fork 4).

The media the team sees can be graphic. The app's own rules hide filtered
media from users; staff need the opposite, so the console is an explicit
exception to the visibility model. That exception must be narrow and enforced
in the database (invariant #2).

## Decision

**The console is one Vite + React DOM SPA in `apps/moderation-console`, with a
`/review` area and an `/admin` area, one login, role-gated.** Desktop-first at
1440x900, usable down to 1280. (forks 1, 3, 4)

**Staff reach data only through RPCs in an exposed `console` schema, and no
staff role has a table grant anywhere.** (§4.2)

- The schema holds functions only. Every function calls `staff.require(...)`,
  writes `moderation.audit_log`, and returns rows shaped for one purpose.
- `console` is added to PostgREST's exposed schemas: `config.toml`
  `api.schemas`, and the hosted API settings, which Eli does when 8a is applied
  (§10 q8).

**Media is signed only under an active claim.** (§4.2)

- Superseded by the amendment below (2026-11-28): reviewers get a 60-second
  ticket under an active claim, never a storage path or a signed URL, and the
  pipeline service's media proxy streams the bytes.
- An admin also needs a `staff.review_entries` row for the current session:
  the per-session acknowledgement after the warning ("this leads to possibly
  improper media") and an explicit confirm.
- Admin case views show media as chips only, never a path or thumbnail.

**The blur is a wellbeing measure, not access control.** (fork 8) Images load
blurred and grayscale. Reveal and colour are separate toggles, logged
best-effort through `console.review_log_reveal`. The access control is the
claim and the signed-URL policy. (Since the amendment below, the claim and the
ticket proxy; there is no signed-URL policy.)

A new package `@safeplace/console-client` wraps the `console.*` RPCs so the
mobile app never bundles staff calls. (Changed 2026-11-28, lead decision: the
wrappers live in `apps/moderation-console/src/api/`. The mobile app never imports
the console, so the separation holds without a package.)

## Alternatives considered

- **Two sites (review and admin).** Rejected (fork 3): two deploys, two
  logins. Role gating in one app, enforced again in SQL, is enough.
- **Next.js.** Rejected: no server rendering is needed for an internal,
  signed-in tool, and a static host is simpler.
- **Expo web.** Rejected: the console is dense, desktop, table-heavy and
  keyboard-driven. Sharing the RN codebase buys little and the mobile bundle
  would risk carrying staff code.
- **A deep link into the mobile app for message reports** (fork 25
  discussion). Rejected: staff are not app users, app RLS lets only
  participants read a thread, and the app shows media unblurred.
- **`public.console_*` functions.** Rejected (§10 q8): a separate schema keeps
  the staff surface out of the app's namespace and makes the "no grants"
  rule easy to audit.
- **Treating the blur as the control.** Rejected: CSS is not a security
  boundary.

## Consequences

- Hosted setup has a manual step: adding `console` to exposed schemas.
- Every console screen needs a matching RPC; there is no generic query
  access.
- The console is a deliberate exception to app visibility rules and is
  documented as `visibility-model.md` section 4b.
- Browser rules: `draggable=false`, context menu blocked, no storage of paths,
  URL dropped from memory on leave.
- Deployment to a static host belongs to production plumbing; 8a runs
  locally.
- Staff review of flagged media stays on legal tracker items #7 and #21.

## Amendment 2026-11-28: tickets and a media proxy, no paths or signed URLs

A security review of the review API found two problems with "media is signed
only under an active claim":

- **The storage path names the uploader.** Paths are `<uploader uuid>/<key>`
  (`api-client` `uploadMedia`), so a reviewer holding a path holds the
  uploader's identity, which fork 10 keeps from them. Every signed URL carries
  the path too.
- **A signed URL is a bearer link of any lifetime.** RLS is evaluated when the
  URL is signed and cannot see the requested expiry, so "60 seconds, enforced
  again by the policy" could not hold. The link outlives the claim and works
  for anyone it is passed to.

**Decision: reviewers never see a path or a signed URL.**

- The `storage.objects` review policy and `console.review_media_path` are
  dropped.
- `console.review_media_ticket(task_id, media_item_id)` needs the caller's
  active claim on that media's task (same parent content) and returns a ticket
  id: a row in `moderation.review_media_tickets` that expires after 60 seconds.
  It writes the `review.media_open` audit row.
- The pipeline service serves `GET /review/media?ticket=<id>` beside the
  worker (same Request → Response shape, ADR 0009). With the service role it
  calls `moderation.redeem_review_media_ticket`, which returns the object only
  while the ticket is unexpired and its holder is still active staff with an
  active claim on the task (an admin also with that session's review entry).
  It then downloads the object and streams it with `Cache-Control: no-store,
  private`, `Content-Disposition: inline`, a raster image or video content type
  (anything else becomes `application/octet-stream`), and no path in any
  header. Any failure is a bare 404. CORS is granted to the configured console
  origin (`REVIEW_CONSOLE_ORIGIN`) only.
- A ticket can be redeemed again until it expires, so an `<img>` may refetch.
  Expired tickets are purged when new ones are issued.

A leaked ticket is worth at most 60 seconds and dies with the claim. The proxy
adds one hop per image, which the 10-minute claim and the small image count per
task make negligible.
