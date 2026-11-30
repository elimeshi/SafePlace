# Legal Sign-Off Tracker

> **None of this is legal advice, and nothing here should be treated as a
> legal conclusion.** This file exists to make sure every point the product
> specs flagged as needing attorney review is tracked in one place and
> doesn't get lost or silently shipped. The product was deliberately
> designed around a specific legal framing — see `00-master-spec.md` §3 —
> but that framing has not yet been validated by counsel.

Source: every "⚖ טעון אישור משפטי" marker across `docs/product/*.md`
(16 feature-specific items), plus the master spec's own consolidated list
in §3.7 (9 items), plus 3 engineering-raised items (ADR 0018), plus 4
engineering-raised items (Phase 8). **32 items total.**

Status legend: 🔴 not yet reviewed · 🟡 in review · 🟢 cleared

## General / cross-cutting (master spec §3.7)

| # | Item | Status |
|---|---|---|
| 1 | Whether the product counts as a "public service" under Israel's Prohibition of Discrimination Law (5761-2000), and whether the chosen framing holds up | 🔴 |
| 2 | Terms of service & privacy policy wording, consistent with the chosen legal approach | 🔴 |
| 3 | Whether the signup flow and choices presented to the user match the legal framing *Phase 5a note (ADR 0028): onboarding step 3 no longer lists the defaults on screen; a "what was set?" link shows them read-only, one tap away. Departs from master §6.2.3's transparency layout.* | 🔴 |
| 4 | Public-facing wording describing the nature of the space (how it's presented externally) | 🔴 |
| 5 | Legal basis for collecting declared gender, retention, and permitted uses *Phase 5a note (ADR 0026): another user's declared gender is no longer readable through the API; only the owner and server-side rules read it.* | 🔴 |
| 6 | Whether a "prefer not to say" gender option is required, and its effect on the onboarding screen | 🔴 |
| 7 | Legal requirements around automated content scanning (LLM) — proportionality, transparency, consent. **Phase 3 built the scanning pipeline and made specific choices counsel should see: what is retained (the model's verdict and confidence, never its free-text reasoning), for how long (90 days), and reachable by whom (service role only) — see ADR 0011. Region blur (ADR 0012, built and switched off) would additionally store machine-altered derivatives of users' photographs. Building it needed no sign-off; switching it on for real users does.** **Phase 4 note (ADR 0015): media is now also scanned from the moment it is attached in the composer, as an author-only draft, including drafts that are never published.** **Phase 8 note (ADR 0021): humans now see flagged media. Reviewers view it blurred until they reveal it, under an active claim, and every media open and reveal is audit-logged; the blur is a wellbeing measure, not access control.** | 🔴 |
| 8 | Legal status of "space" (group) admins — are they officeholders, and what's their liability | 🔴 |
| 9 | Moderation policy — the platform's responsibility for content posted on it. **Phase 8 note (ADRs 0022, 0023): the strikes ladder, suspension, ban and the appeal flow are now built; not cleared for production.** | 🔴 |

## Feature-specific

| # | Item | Source | Status |
|---|---|---|---|
| 10 | Location-tagging data collection/retention policy — proportionality and consent | `02-post-creation-spec.md` §3.5 | 🔴 |
| 11 | Cross-gender tagging mechanism — risk of unwanted exposure, conflict with personal consumption control | `02-post-creation-spec.md` §3.6 | 🔴 |
| 12 | Comment-level media classification confirmed equivalent to post-level — confirm this holds up the same way legally. *Phase 4 note: comment media is built on the same `media_items` pipeline as post media; still unreviewed.* | `03-single-post-spec.md` §3.4 | 🔴 |
| 13 | External link sharing — does the link require signup to view, or is the post openly viewable outside the product. *Phase 4 note: copy-link is built for public posts only (`canCopyExternalLink`), no media, no preview; opening requires sign-in.* | `03-single-post-spec.md` §5.4 | 🔴 |
| 14 | Filtering-still-applies-inside-groups vs. the Family Space exception — needs precise ToS wording | `04-group-page-spec.md` §3.3 | 🔴 |
| 15 | Group admin status/liability for content posted in their group | `04-group-page-spec.md` §5.3 | 🔴 (duplicate of #8, track jointly) |
| 16 | "Number without list" privacy decision — does follower count alone require disclosure in the privacy policy. *Phase 4 note (ADR 0016): like and comment counts are now shown, never lists; this item covers them too.* *Phase 5a note (ADR 0026): the profile also shows a groups number (public and private-visible groups only); lists stay owner-only.* | `05-personal-area-spec.md` §2.5 | 🔴 |
| 17 | Auto-swap to neutral avatar when a profile photo is filtered — must be worded as filtering, not blocking/judgment *Phase 5a note: a filtered photo renders exactly like "no photo" (the initial); 12 code-drawn presets added as an alternative to a photo.* | `05-personal-area-spec.md` §2.6.1 | 🔴 |
| 18 | Private messaging in a gender-separated product — can men and women message at all, in what contexts, mutual opt-in vs. open model, how separation is enforced within a conversation | `05-personal-area-spec.md` §4.2 | 🔴 |
| 19 | Gender-change mechanism — once-per-year limit, 24h activation delay, warning copy | `06-settings-spec.md` §4.3.2 | 🔴 |
| 20 | Account deletion policy — 30-day hold period, fate of comments left on others' posts, GDPR / Israeli data-protection law compliance | `06-settings-spec.md` §4.3.3 | 🔴 |
| 21 | Moderation staff structure — employment terms, training, oversight, exposure to sensitive content, mental-health/wellbeing requirements. *Phase 8 note (ADRs 0020, 0021): a hired team now views flagged images in the console. Our mitigations are the blur, the reveal log, anonymized tasks and 2FA; wellbeing, employment terms and training remain HR/legal.* | `07-moderation-spec.md` §4.1 | 🔴 |
| 22 | Cross-gender user search/discoverability — is this required to be possible by anti-discrimination law (default: yes, opt-out available) *Phase 5a note: the discoverability setting (everyone / followers / nobody) ships; it affects follow suggestions now, search in Phase 7.* | `08-search-spec.md` §1.2 | 🔴 |
| 23 | No server-side search history storage — strong privacy decision; confirm compliant with Israeli privacy law, and confirm implications for moderation's ability to detect malicious search patterns | `08-search-spec.md` §6.1 | 🔴 |
| 24 | Private messaging overall mechanism and wording — communication freedom framed as non-discrimination, not "encouragement" of cross-gender contact | `09-messages-spec.md` §1.2 | 🔴 |
| 25 | Gender separation toggle in messages, as a "dangerous setting" requiring double-confirmation — exact warning copy | `09-messages-spec.md` §5.2.1 | 🔴 |

## Engineering-raised (ADR 0018, 2026-10-30)

| # | Item | Source | Status |
|---|---|---|---|
| 26 | Automated classification of media into violence / religion / addictions levels — in particular classifying *non-Jewish religious imagery* as filterable content; whether the viewer-side framing (§3.6) extends to these groups | `docs/decisions/0018-multi-group-content-classification.md`, `docs/architecture/content-categories.md` §1–§3 | 🔴 |
| 27 | Level-3 "prohibited content" (nudity, gore, self-harm, idolatry/missionary) is removed by moderation rather than filtered — needs a Terms-of-Service basis and the enforcement-ladder wording. *Phase 8 note (ADRs 0022-0024): level-3 media is now removed by a reviewer's verdict, hidden from everyone including the uploader, and a conduct case opens for the uploader; the ToS basis is still unreviewed.* | `content-categories.md` §2, `07-moderation-spec.md` §5 | 🔴 |
| 28 | User images are sent to a third-party model API (Anthropic) for classification — privacy-policy disclosure, DPA, retention (Anthropic states uploads are not used for training and are not stored beyond the request) | ADR 0004, ADR 0018, Anthropic vision docs FAQ | 🔴 |

## Engineering-raised (Phase 8, 2026-11-22)

| # | Item | Source | Status |
|---|---|---|---|
| 29 | Retention of removed media (90 days, then purged) and legal holds, including the automatic hold for "minors risk". *Hardening note (2026-11-28): a conduct case now keeps a text snapshot of the reported post, comment or message (text, author id, kind, created_at; no media) taken at case creation, so the case survives the author deleting the content. The snapshot is cleared by the same daily purge, `removed_media_hold_days` after the case is resolved, unless a legal hold covers the content or the case subject; the case record itself is kept. Removed or held media rows and their bytes are deleted only by that purge; a user may still delete the post, comment or message carrying them, which detaches the media (hidden from the app, kept for the purge). Follow-up (6b review, lead decision pending Eli): a hold is never disclosed to its subject. A user deleting their own removed or held media, or a post, comment or message a legal hold covers (on the content, its author, or anything the delete would cascade to), sees it gone, but it is kept (soft-deleted, hidden from everyone in the app, readable by staff) until the hold is released, then purged. This is retention without the user's knowledge while a hold stands.* | ADR 0024, `docs/plans/phase-8-admin-portal.md` §9, migration `20261122100350_enforcement_hardening.sql` | 🔴 |
| 30 | Reporting to authorities: the procedure, which agency, what is preserved, and who decides. Built as an offline record only (agency, date, reference); the console sends nothing | ADR 0024, `docs/plans/phase-8-admin-portal.md` §9 | 🔴 |
| 31 | Audit log retention (2 years, a placeholder) and staff-activity logging (reveals, sign-ins) as employee monitoring | ADR 0024, `docs/plans/phase-8-admin-portal.md` §9 | 🔴 |
| 32 | Suspension and ban: hiding a banned user's content, appeal rights, and the Terms-of-Service basis for each rule in the catalogue | ADR 0023, `docs/plans/phase-8-admin-portal.md` §9 | 🔴 |

## Process

- This tracker is a development-time aid, not a substitute for actually
  engaging counsel. Per Eli's own master spec (§8.2.1), legal review is the
  first recommended near-term step alongside design and additional screen
  characterization.
- **Before shipping any of the following to production, confirm its
  tracker item is 🟢, not just built and working:** gender-change flow,
  account deletion, cross-gender messaging, automated LLM content scanning
  (now four groups — items 7 and 26–28), group admin terms, location tagging, cross-gender tagging.
- Engineering should build all of the above per spec — being legally
  unreviewed doesn't block development — but flag explicitly before any
  production launch involving these flows.
