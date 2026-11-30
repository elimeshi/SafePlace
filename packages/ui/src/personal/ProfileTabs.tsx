import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../content/Icon";
import { personalCopy } from "./copy";
import { profileTabsBarStyle, resolveProfileTabStyle } from "./Profile.styles";

export type ProfileTab = "posts" | "grid";

export interface ProfileTabsProps {
  value: ProfileTab;
  onChange?: (tab: ProfileTab) => void;
  postsLabel?: string;
  gridLabel?: string;
}

/** Lab `.ptabs`: posts / photos, the active one underlined in primary. */
export function ProfileTabs({ value, onChange, postsLabel = personalCopy.tabs.posts, gridLabel = personalCopy.tabs.grid }: ProfileTabsProps) {
  const tabs: Array<[ProfileTab, IconName, string]> = [
    ["posts", "list", postsLabel],
    ["grid", "grid", gridLabel],
  ];
  return (
    <View style={profileTabsBarStyle} accessibilityRole="tablist">
      {tabs.map(([key, icon, label]) => {
        const s = resolveProfileTabStyle(key === value);
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: key === value }} onPress={() => onChange?.(key)} style={s.tab}>
            <Icon name={icon} size={18} color={s.iconColor} />
            <Text style={s.label}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
