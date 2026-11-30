import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../content/Icon";
import { arrowNames, useDirection } from "../foundation/direction";
import { rubik } from "../foundation/style";
import { theme } from "../theme";
import { personalCopy } from "./copy";

export interface TopBarProps {
  title: string;
  onBack?: () => void;
  /** "⋯" at the end (profile menu). */
  onMore?: () => void;
  /** Text action at the end (edit profile "שמירה"); `dim` disables it. */
  action?: { label: string; onPress?: () => void; dim?: boolean };
  backLabel?: string;
  moreLabel?: string;
}

/** Personal-area lab `.topbar`: back, one-line title, optional more button or text action. */
export function TopBar({
  title,
  onBack,
  onMore,
  action,
  backLabel = personalCopy.topBar.back,
  moreLabel = personalCopy.topBar.more,
}: TopBarProps) {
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
      testID="top-bar"
    >
      <IconButton icon={arrowNames(dir).back} label={backLabel} onPress={onBack} testID="top-bar-back" />
      <Text accessibilityRole="header" numberOfLines={1} style={{ ...rubik(16.5), color: theme.colors.ink900, flex: 1, minWidth: 0 }}>
        {title}
      </Text>
      {onMore ? <IconButton icon="more-horizontal" label={moreLabel} onPress={onMore} /> : null}
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: action.dim }}
          disabled={action.dim}
          onPress={action.onPress}
          style={{ paddingVertical: 8, paddingHorizontal: 10, opacity: action.dim ? 0.4 : 1 }}
          testID="top-bar-action"
        >
          <Text style={{ ...rubik(15), color: theme.colors.primary }}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function IconButton({ icon, label, onPress, testID }: { icon: IconName; label: string; onPress?: () => void; testID?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }}
      testID={testID}
    >
      <Icon name={icon} size={22} color={theme.colors.ink700} />
    </Pressable>
  );
}
