import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Avatar } from "../content/Avatar";
import { Icon, type IconName } from "../content/Icon";
import { MiniButton } from "../content/MiniButton";
import { resolveNoteBannerStyle, resolvePeopleRowStyle } from "./Settings.styles";

export interface PeopleRowProps {
  name: string;
  /** Bio line or "נחסם ב-…" — one line, ellipsised. */
  subtitle?: string;
  /** Already resolved for this viewer (block list: never a photo, plan §7). */
  avatarSrc?: string;
  avatarPreset?: number | null;
  /** Stand-in inside the disc (dev fixtures: the lab's abstract scene, never a person). */
  avatarSlot?: ReactNode;
  /** 46 in people lists, 44 in the block list. */
  avatarSize?: number;
  /** Secondary mini button at the end: "הסרת מעקב", "ביטול חסימה". */
  actionLabel?: string;
  onAction?: () => void;
  onPress?: () => void;
  /** Hairline above (lab `.prow + .prow`): pass for every row but the first. */
  divider?: boolean;
  testID?: string;
}

/** Lab `.prow`: a person in my following / followers / block list. */
export function PeopleRow({
  name,
  subtitle,
  avatarSrc,
  avatarPreset,
  avatarSlot,
  avatarSize = 46,
  actionLabel,
  onAction,
  onPress,
  divider = false,
  testID,
}: PeopleRowProps) {
  const s = resolvePeopleRowStyle(divider);
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} style={s.row} testID={testID}>
      <Avatar src={avatarSrc} preset={avatarPreset} slot={avatarSlot} name={name} size={avatarSize} />
      <View style={s.text}>
        <Text style={s.name} numberOfLines={1}>
          {name}
        </Text>
        {subtitle ? (
          <Text style={s.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {actionLabel ? <MiniButton variant="secondary" label={actionLabel} onPress={onAction} /> : null}
    </Pressable>
  );
}

/** Lab `.note`: a quiet explanation above a list ("רק אתה רואה את הרשימה הזו."). */
export function NoteBanner({ text, icon = "info" }: { text: string; icon?: IconName }) {
  const s = resolveNoteBannerStyle();
  return (
    <View style={s.banner}>
      <Icon name={icon} size={s.iconSize} color={s.iconColor} />
      <Text style={s.text}>{text}</Text>
    </View>
  );
}
