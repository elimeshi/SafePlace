import { NO_RESTRICTION, type AccountRestriction } from "@safeplace/api-client";

/**
 * DEV-ONLY restriction fixtures for the lab's phone screens, picked by the same
 * `?fixtures=<scene>` as the feed (web, __DEV__): `/?fixtures=mBanner`,
 * `mBlockedSheet`, `mAppealSent`, `mBanned`. The lab's data; no network.
 */
export interface RestrictionFixture {
  restriction: AccountRestriction;
  sheetOpen?: boolean;
  draft?: string;
}

// Local time, as the lab prints it (16.11.2026, 14:30).
const at = (d: number, h = 12, m = 0) => new Date(2026, 10, d, h, m).toISOString();

export const FIXTURE_NOW = new Date(2026, 10, 15, 12);

const SUSPENDED: AccountRestriction = {
  ...NO_RESTRICTION,
  state: "suspended",
  until: at(16, 14, 30),
  decidedAt: at(14, 15),
  ruleKey: "harassment",
  actionId: "fixture-action-1",
  contentRef: { kind: "comment", createdAt: at(14, 11), excerpt: "אתה לא מבין כלום בכלל!!", media: false },
};

const BANNED: AccountRestriction = {
  ...NO_RESTRICTION,
  state: "banned",
  decidedAt: at(10, 18),
  ruleKey: "physical_threat",
  actionId: "fixture-action-2",
  contentRef: { kind: "message", createdAt: at(10, 9), excerpt: "אני אחכה לך ליד הבית הערב", media: false },
};

export const RESTRICTION_FIXTURES: Record<string, RestrictionFixture> = {
  mBanner: { restriction: SUSPENDED },
  mBlockedSheet: { restriction: SUSPENDED, sheetOpen: true, draft: "כתבתי את זה בכעס אחרי ויכוח, אבל לא איימתי על אף אחד" },
  mAppealSent: { restriction: { ...SUSPENDED, appealState: "pending" }, sheetOpen: true },
  mBanned: { restriction: BANNED },
};
