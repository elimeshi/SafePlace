import { createContext, useContext, type ReactNode } from "react";
import type { InviteResult, SettingsApi } from "../../api/settings";

/** Dev fixtures only: the UI state a settings or staff lab screen shows on first load. */
export interface SettingsPreset {
  /** Unsaved values (lab aSettings: high_min 0.80 → 0.75). */
  draft?: Record<string, unknown>;
  /** Opens the confirm dialog with this reason typed (lab aSettingConfirm). */
  reason?: string;
  /** Opens the invite dialog filled in, with its result (lab aInvite). */
  invite?: { name: string; role: "reviewer" | "admin" | "senior_admin"; email: string; result?: InviteResult };
}

const Ctx = createContext<{ api: SettingsApi; preset?: SettingsPreset } | null>(null);

export function SettingsProvider({ api, preset, children }: { api: SettingsApi; preset?: SettingsPreset; children: ReactNode }) {
  return <Ctx.Provider value={{ api, preset }}>{children}</Ctx.Provider>;
}

export function useSettings() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSettings outside SettingsProvider");
  return v;
}
