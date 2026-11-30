import { createContext, useContext } from "react";
import { NO_RESTRICTION, type AccountRestriction } from "@safeplace/api-client";
import type { WriteAction } from "@safeplace/visibility-policy";
import type { RestrictionSurface } from "./model";

export interface RestrictionContextValue {
  restriction: AccountRestriction;
  surface: RestrictionSurface;
  openSheet: () => void;
  /** Runs `fn` unless the account may not do `action`; then opens the blocked sheet instead. */
  guard: (action: WriteAction, fn: () => void) => void;
  /** Like `guard`, but asks the server first (a suspension may have started since the app loaded). */
  guardFresh: (action: WriteAction) => Promise<boolean>;
  /**
   * A write of `action` failed: true when enforcement blocks that action and the sheet / banned screen took
   * over (no generic error then). Writes a suspension allows (report, mute, …) keep their generic error.
   */
  handleWriteError: (e: unknown, action: WriteAction) => Promise<boolean>;
  refresh: () => Promise<AccountRestriction>;
  appeal: (actionId: string, note: string) => Promise<void>;
}

/** Outside the provider (dev fixture hosts) nothing is restricted and nothing is mapped. */
export const RestrictionContext = createContext<RestrictionContextValue>({
  restriction: NO_RESTRICTION,
  surface: "none",
  openSheet: () => undefined,
  guard: (_a, fn) => fn(),
  guardFresh: () => Promise.resolve(false),
  handleWriteError: () => Promise.resolve(false),
  refresh: () => Promise.resolve(NO_RESTRICTION),
  appeal: () => Promise.resolve(),
});

export const useRestriction = () => useContext(RestrictionContext);
