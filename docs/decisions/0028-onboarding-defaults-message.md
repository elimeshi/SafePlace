# 0028 — Onboarding Defaults as a Message; `hideWomenAccounts` Withdrawn

## Status

Accepted (2026-11-30). Eli's product decisions of 2026-11-23, Phase 5a.

## Context

Master spec §6.2.3 makes onboarding step 3 the transparency step: the new user sees the
defaults set for them, as read-only toggles, and learns they can change them. Since ADR
0018 there are four content groups with levels 0–2, so the step showed five on/off rows:
four groups plus `hideWomenAccounts`. Two problems:

- Eli: a list of category defaults is messy for a new user. The on/off rows also could
  not express levels (backlog §K: a woman at level 1 saw "off" for the women row).
- `hideWomenAccounts` has no defined meaning and nothing enforces it (backlog §J), yet
  the row told men "you don't see accounts defined as female" and that it could be
  changed in the personal area. The app does not do what the row says.

## Decision

- **Step 3 is a clean message** ("we saved recommended content-filter defaults for your
  account; you can see and change them anytime in Settings → Content filter") **with a
  quiet "what was set?" link** that opens a read-only sheet of the four groups and their
  levels, computed by `resolveDefaultFilterSettings`. Title and button are unchanged.
- **`hideWomenAccounts` is removed from every screen** (onboarding, settings) until it has
  a product and legal definition. The column stays and stays unenforced.

## Alternatives considered

- **Keep the toggle list** (§6.2.3 as written). Rejected by Eli as cluttered.
- **Message only, no sheet.** Cleanest, but the "what" would leave onboarding entirely.
  Rejected: transparency stays one tap away.
- **Keep the `hideWomenAccounts` row greyed with "soon".** Still promises a mechanism that
  does not exist. Rejected.

## Consequences

- Departs from master spec §6.2.3; the spec is not edited (CLAUDE.md §6). Flagged for a
  clarification note when Eli confirms the wording.
- Legal tracker **#3** (signup flow vs the legal framing) gets a note: the defaults are
  shown one tap away, not on the screen. It stays 🔴; this ADR is not a sign-off.
- Backlog §K "onboarding women row is yes/no" is resolved by this ADR. Backlog §J
  `hideWomenAccounts` stays open, with a note that it is now shown nowhere.
