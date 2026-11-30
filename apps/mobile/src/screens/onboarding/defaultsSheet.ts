import { CONTENT_GROUP_LABELS_HE } from "@safeplace/shared-types";
import { CONTENT_GROUPS, resolveDefaultFilterSettings, type ContentGroup, type Gender } from "@safeplace/visibility-policy";
// Deep import: the ui index pulls in react-native, which vitest cannot load; copy.ts is plain data.
import { personalCopy } from "@safeplace/ui/src/personal/copy";
import { onboardingCopy } from "./copy";

export interface DefaultsSheetModel {
  rows: { group: ContentGroup; label: string; level: string }[];
  footer: string;
}

/**
 * The read-only "what was set?" sheet of onboarding step 3 (ADR 0028): the
 * four groups and their level names, straight from resolveDefaultFilterSettings
 * (never re-derived here). Same rows and wording for both genders.
 */
export function defaultsSheetModel(gender: Gender): DefaultsSheetModel {
  const { contentLevels } = resolveDefaultFilterSettings(gender);
  const { levelNames, descriptions } = personalCopy.filter;
  return {
    rows: CONTENT_GROUPS.map((group) => ({ group, label: CONTENT_GROUP_LABELS_HE[group], level: levelNames[contentLevels[group]] ?? "" })),
    footer: `${descriptions.sex[contentLevels.sex] ?? ""} ${onboardingCopy.defaults.sheetFooter}`,
  };
}
