import type { ReactElement, ReactNode } from "react";
import { View } from "react-native";
import { BottomTabs, DangerConfirmSheet, Toast } from "@safeplace/ui";
import { resolveDefaultFilterSettings, type FilterSettings, type Gender } from "@safeplace/visibility-policy";
import { theme } from "@/lib/theme";
import { AppBar, LabCard, POSTS, Phone, ScrollArea, StatusBarMock } from "./fixtures";
import { applyChange, buildWarning, type FilterChange } from "@/screens/settings/dangerous";
import { FeedPrefsBody, FilterBody, SettingsTopBar } from "@/screens/settings/FilterParts";
import { filterCopy } from "@/screens/settings/filterCopy";
import { DefaultsCard, DefaultsSheet } from "@/screens/onboarding/DefaultsStep";
import { ScreenGradient } from "@/screens/onboarding/ScreenGradient";

/**
 * Phase 5a content filter, double confirm, feed preferences, the "why" sheet
 * confirm and onboarding step 3 — docs/design/phase-5a-personal/personal-lab.html
 * (`?bare=1&screen=<name>`), rebuilt from the real pieces at 390×844. Spread
 * into SCENES (scenes.tsx); cases in scripts/pixel-compare/cases-5a-filter.json.
 */

const noop = () => {};

/** Lab MY_LEVELS with both toggles on. */
const MINE: FilterSettings = applyChange(
  { ...resolveDefaultFilterSettings("male"), filterAppliesToAvatars: true, showSuggestedPosts: true },
  { kind: "level", group: "violence", from: 0, to: 1 }
);

/** Lab WARN variants (state control `warn`), as the changes that produce them. */
const WARN: Record<"loosen" | "tighten" | "avatars" | "suggest", FilterChange> = {
  loosen: { kind: "level", group: "sex", from: 0, to: 1 },
  tighten: { kind: "level", group: "violence", from: 1, to: 0 },
  avatars: { kind: "avatars", to: false },
  suggest: { kind: "suggested", to: false },
};

function Confirm({ change, step, typed = "" }: { change: FilterChange; step: 1 | 2; typed?: string }) {
  const w = buildWarning(change);
  return (
    <DangerConfirmSheet
      step={step}
      from={w.from}
      to={w.to}
      body={w.body}
      typed={typed}
      onTypedChange={noop}
      onCancel={noop}
      onContinue={noop}
      onConfirm={noop}
      onBack={noop}
    />
  );
}

const SettingsShell = ({ name, title, children, overlay }: { name: string; title: string; children: ReactNode; overlay?: ReactNode }) => (
  <Phone name={name} bare>
    <StatusBarMock />
    <SettingsTopBar title={title} />
    <ScrollArea>{children}</ScrollArea>
    {overlay}
  </Phone>
);

const filter = (name: string, overlay?: ReactNode, settings = MINE) => (
  <SettingsShell name={name} title={filterCopy.filterTitle} overlay={overlay}>
    <FilterBody settings={settings} />
  </SettingsShell>
);

const onb = (name: string, gender?: Gender) => (
  <Phone name={name} bare>
    <ScreenGradient variant="fullBleed">
      <StatusBarMock dark />
      <View style={{ flex: 1, justifyContent: "center", padding: 27.8 }}>
        <DefaultsCard />
      </View>
    </ScreenGradient>
    {gender ? <DefaultsSheet gender={gender} /> : null}
  </Phone>
);

export const SCENES_5A_FILTER: Record<string, () => ReactElement> = {
  filter: () => filter("filter"),
  filterWarn: () => filter("filterWarn", <Confirm change={WARN.loosen} step={1} />),
  "filterWarn-tighten": () => filter("filterWarn-tighten", <Confirm change={WARN.tighten} step={1} />),
  "filterWarn-avatars": () => filter("filterWarn-avatars", <Confirm change={WARN.avatars} step={1} />),
  "filterWarn-suggest": () => filter("filterWarn-suggest", <Confirm change={WARN.suggest} step={1} />),
  filterType: () => filter("filterType", <Confirm change={WARN.loosen} step={2} />),
  filterTypeReady: () => filter("filterTypeReady", <Confirm change={WARN.loosen} step={2} typed="מאשר" />),
  filterDone: () => filter("filterDone", <Toast message={filterCopy.updated} bottom={28} />, applyChange(MINE, WARN.loosen)),
  whyConfirm: () => (
    <Phone name="whyConfirm" bare>
      <StatusBarMock />
      <AppBar />
      <ScrollArea>
        {/* Lab `.pf-flat .feed` (Q6 full-width posts): no padding, no gap, white ground. */}
        <View style={{ backgroundColor: theme.colors.surface }}>
          <LabCard post={POSTS[2]!} />
        </View>
      </ScrollArea>
      <BottomTabs active="home" onChange={noop} />
      <Confirm change={WARN.suggest} step={1} />
    </Phone>
  ),
  feedPrefs: () => (
    <SettingsShell name="feedPrefs" title={filterCopy.feedTitle}>
      <FeedPrefsBody settings={MINE} />
    </SettingsShell>
  ),
  onbDefaults: () => onb("onbDefaults"),
  onbDefaultsSheet: () => onb("onbDefaultsSheet", "male"),
  "onbDefaultsSheet-female": () => onb("onbDefaultsSheet-female", "female"),
};
