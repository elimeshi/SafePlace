import { Pressable, Text, View } from "react-native";
import { CONTENT_GROUP_LABELS_HE } from "@safeplace/shared-types";
import { CONTENT_GROUPS, type FilterSettings } from "@safeplace/visibility-policy";
import { Icon, LevelPicker, SettingsGroup, SettingsRow, arrowNames, assistant, lh, personalCopy, rubik, useDirection } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import type { FilterChange } from "./dangerous";
import { filterCopy } from "./filterCopy";

/**
 * Presentational pieces of the Content filter and Feed preferences screens
 * (personal-lab.html `filter`, `feedPrefs`), shared by the routes and the
 * Gallery. They only report a requested change; the screen routes it through
 * the double confirm (useDangerousChange).
 */

/** Lab `.topbar`: back button and title over a hairline. */
export function SettingsTopBar({ title, onBack }: { title: string; onBack?: () => void }) {
  const dir = useDirection();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingTop: 2,
        paddingHorizontal: 8,
        paddingBottom: 8,
        minHeight: 52,
        backgroundColor: theme.colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.ink100,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={filterCopy.back}
        onPress={onBack}
        style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }}
      >
        <Icon name={arrowNames(dir).back} size={22} color={theme.colors.ink700} />
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={{ ...rubik(16.5), color: theme.colors.ink900, flex: 1, minWidth: 0 }}>
        {title}
      </Text>
    </View>
  );
}

export interface FilterBodyProps {
  settings: FilterSettings;
  onRequest?: (change: FilterChange) => void;
}

/** Lab `filterBody`: intro, the four Q2 level pickers, the level-3 line, the two toggles. */
export function FilterBody({ settings, onRequest }: FilterBodyProps) {
  return (
    <View>
      <Text style={{ ...assistant(14.5), lineHeight: lh(14.5, 1.55), color: theme.colors.ink500, paddingTop: 4, paddingHorizontal: 18, paddingBottom: 14 }}>
        {filterCopy.intro}
      </Text>
      {CONTENT_GROUPS.map((group) => {
        const from = settings.contentLevels[group];
        return (
          <LevelPicker
            key={group}
            title={CONTENT_GROUP_LABELS_HE[group]}
            descriptions={personalCopy.filter.descriptions[group]}
            value={from}
            onSelect={onRequest ? (to) => onRequest({ kind: "level", group, from, to }) : undefined}
          />
        );
      })}
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 9, marginTop: 2, marginHorizontal: 18, marginBottom: 16 }}>
        <View style={{ marginTop: 1 }}>
          <Icon name="info" size={17} color={theme.colors.ink400} />
        </View>
        <Text style={{ ...assistant(13), lineHeight: lh(13, 1.5), color: theme.colors.ink500, flex: 1 }}>{filterCopy.levelThree}</Text>
      </View>
      <SettingsGroup>
        <SettingsRow
          title={filterCopy.avatars.title}
          hint={filterCopy.avatars.hint}
          trailing={{ toggle: settings.filterAppliesToAvatars }}
          onPress={onRequest ? () => onRequest({ kind: "avatars", to: !settings.filterAppliesToAvatars }) : undefined}
          testID="filter-avatars"
        />
        <SuggestedRow settings={settings} onRequest={onRequest} />
      </SettingsGroup>
    </View>
  );
}

/** "Show suggested posts": the same setting in Content filter and Feed preferences (06 §3.5). */
function SuggestedRow({ settings, onRequest }: FilterBodyProps) {
  return (
    <SettingsRow
      title={filterCopy.suggested.title}
      hint={filterCopy.suggested.hint}
      trailing={{ toggle: settings.showSuggestedPosts }}
      onPress={onRequest ? () => onRequest({ kind: "suggested", to: !settings.showSuggestedPosts }) : undefined}
      testID="filter-suggested"
    />
  );
}

/** Lab `feedPrefs`: suggested posts (through the same confirm), dark mode and language "בקרוב". */
export function FeedPrefsBody({ settings, onRequest }: FilterBodyProps) {
  return (
    <View style={{ paddingTop: 14 }}>
      <SettingsGroup>
        <SuggestedRow settings={settings} onRequest={onRequest} />
      </SettingsGroup>
      <SettingsGroup>
        <SettingsRow icon="moon" title={filterCopy.darkMode} soon />
        <SettingsRow icon="globe" title={filterCopy.language} soon />
      </SettingsGroup>
    </View>
  );
}
