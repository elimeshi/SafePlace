import { CONTENT_GROUP_LABELS_HE } from "@safeplace/shared-types";
import { CONTENT_GROUPS, type ContentGroup, type FilterSettings } from "@safeplace/visibility-policy";
// Deep imports: the ui index pulls in react-native, which vitest cannot load; these are plain data / functions.
import { isTypedConfirmMatch } from "@safeplace/ui/src/personal/confirm";
import { personalCopy } from "@safeplace/ui/src/personal/copy";
import { filterCopy } from "./filterCopy";

/**
 * The one module that decides which settings are dangerous and what the
 * double confirm says about a change (06 §4, invariant #7, phase-5a plan §3.4,
 * decision 4). Every entry point — Content filter, Feed preferences, the
 * Phase 4 "why am I seeing this?" sheet — routes through it.
 */

/** Decision 4: every control in the Content filter category, in both directions. */
export const DANGEROUS_SETTINGS = [...CONTENT_GROUPS, "filterAppliesToAvatars", "showSuggestedPosts"] as const;
export type DangerousSetting = (typeof DANGEROUS_SETTINGS)[number];

export function requiresDoubleConfirm(setting: string): setting is DangerousSetting {
  return (DANGEROUS_SETTINGS as readonly string[]).includes(setting);
}

/** One change per flow (plan §3.4). */
export type FilterChange =
  | { kind: "level"; group: ContentGroup; from: number; to: number }
  | { kind: "avatars"; to: boolean }
  | { kind: "suggested"; to: boolean };

export interface ChangeWarning {
  /** The struck-through side of the from → to line. */
  from: string;
  to: string;
  body: string;
}

const levelName = (level: number) => personalCopy.filter.levelNames[level] ?? String(level);

/** The step 1 model: what changes, that it applies now, that it can be changed again anytime. */
export function buildWarning(change: FilterChange): ChangeWarning {
  const w = filterCopy.warn;
  switch (change.kind) {
    case "level": {
      const group = CONTENT_GROUP_LABELS_HE[change.group];
      const from = levelName(change.from);
      const to = levelName(change.to);
      const effect = w.levelEffect[change.group]?.[change.to] ?? personalCopy.filter.descriptions[change.group][change.to];
      return {
        from: `${group} · ${from}`,
        to: `${group} · ${to}`,
        body: `${w.levelLead(group, from, to)} ${w.now} ${effect} ${w.tail}`,
      };
    }
    case "avatars":
      return change.to ? w.avatarsOn : w.avatarsOff;
    case "suggested":
      return change.to ? w.suggestedOn : w.suggestedOff;
  }
}

/** The `updateFilterSettings` patch for a change (the four levels are written together). */
export function patchOf(change: FilterChange, current: FilterSettings): Partial<Omit<FilterSettings, "hideContentWithWomen">> {
  switch (change.kind) {
    case "level":
      return { contentLevels: { ...current.contentLevels, [change.group]: change.to } };
    case "avatars":
      return { filterAppliesToAvatars: change.to };
    case "suggested":
      return { showSuggestedPosts: change.to };
  }
}

/** The settings as they read after a successful write (the screen shows the new value). */
export function applyChange(current: FilterSettings, change: FilterChange): FilterSettings {
  const next = { ...current, ...patchOf(change, current) } as FilterSettings;
  return { ...next, hideContentWithWomen: next.contentLevels.sex === 0 };
}

// ---- the step machine: step 1 → (cancel | continue) → step 2 → (back | confirm) → write once ----

export type FlowState =
  | { step: "idle" }
  | { step: 1; change: FilterChange }
  | { step: 2; change: FilterChange; typed: string }
  | { step: "saving"; change: FilterChange };

export type FlowEvent =
  | { type: "open"; change: FilterChange }
  | { type: "cancel" }
  | { type: "continue" }
  | { type: "type"; text: string }
  | { type: "back" }
  | { type: "confirm" }
  | { type: "settled" };

export const IDLE: FlowState = { step: "idle" };

/**
 * Pure transition. `write` is set on exactly one transition — step 2 with the
 * word typed exactly → saving — so a double tap or a stray confirm can never
 * write twice, and cancel / back / scrim never write at all.
 */
export function flowStep(state: FlowState, event: FlowEvent): { state: FlowState; write?: FilterChange } {
  switch (event.type) {
    case "open":
      return state.step === "idle" ? { state: { step: 1, change: event.change } } : { state };
    case "cancel":
      return state.step === 1 || state.step === 2 ? { state: IDLE } : { state };
    case "continue":
      return state.step === 1 ? { state: { step: 2, change: state.change, typed: "" } } : { state };
    case "type":
      return state.step === 2 ? { state: { ...state, typed: event.text } } : { state };
    case "back":
      // "חזרה" returns to the warning; nothing is written.
      return state.step === 2 ? { state: { step: 1, change: state.change } } : { state };
    case "confirm":
      if (state.step !== 2 || !isTypedConfirmMatch(state.typed, personalCopy.confirm.word)) return { state };
      return { state: { step: "saving", change: state.change }, write: state.change };
    case "settled":
      return state.step === "saving" ? { state: IDLE } : { state };
  }
}
