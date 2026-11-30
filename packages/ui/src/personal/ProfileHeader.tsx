import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Avatar } from "../content/Avatar";
import { Icon, type IconName } from "../content/Icon";
import { formatCount } from "../feed/copy";
import { personalCopy, type PersonalCopy } from "./copy";
import {
  PROFILE_AVATAR_SIZE,
  PROFILE_BUTTON_ICON_SIZE,
  resolveProfileButtonStyle,
  resolveProfileHeaderStyle,
  type ProfileButtonKind,
} from "./Profile.styles";
import { SoonPill } from "./SettingsRow";

export interface ProfileCounts {
  followers: number;
  following: number;
  groups: number;
}

/** Lab `.counts`: three numbers, never the lists behind them (invariant #5). */
export function CountRow({ counts, copy }: { counts: ProfileCounts; copy?: Partial<PersonalCopy["profile"]> }) {
  const s = resolveProfileHeaderStyle();
  const c = { ...personalCopy.profile, ...copy };
  const cells: Array<[number, string]> = [
    [counts.followers, c.followers],
    [counts.following, c.following],
    [counts.groups, c.groups],
  ];
  return (
    <View style={s.counts}>
      {cells.map(([n, label]) => (
        <View key={label} style={s.count}>
          <Text style={s.countNumber}>{formatCount(n)}</Text>
          <Text style={s.countLabel}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

function ProfileButton({
  kind,
  narrow = false,
  icon,
  label,
  children,
  onPress,
  a11yLabel,
}: {
  kind: ProfileButtonKind;
  narrow?: boolean;
  icon?: IconName;
  label?: string;
  children?: ReactNode;
  onPress?: () => void;
  a11yLabel?: string;
}) {
  const s = resolveProfileButtonStyle(kind, narrow);
  const disabled = kind === "disabled";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={s.container}
    >
      {icon ? <Icon name={icon} size={PROFILE_BUTTON_ICON_SIZE} color={s.iconColor} /> : null}
      {label ? <Text style={s.label}>{label}</Text> : null}
      {children}
    </Pressable>
  );
}

export interface ProfileHeaderProps {
  name: string;
  /** Full bio; the header clamps it to two lines (About shows all of it). */
  bio?: string;
  /** Already resolved for this viewer (resolveProfileAvatar): a filtered photo is never passed. */
  avatarSrc?: string;
  avatarPreset?: number | null;
  /** Replaces the default <Avatar> (e.g. the owner's photo with a processing badge). */
  avatar?: ReactNode;
  counts: ProfileCounts;
  /** Own profile: edit / new post / about instead of follow / message / about. */
  own?: boolean;
  following?: boolean;
  /** visibility-policy `canFollow` / the card's `can_follow`: when false (and not following) no follow button is offered. */
  canFollow?: boolean;
  onToggleFollow?: () => void;
  onEdit?: () => void;
  onCompose?: () => void;
  onAbout?: () => void;
  copy?: Partial<PersonalCopy["profile"]>;
  soonLabel?: string;
}

/**
 * Public profile header (05 §2.1, Q1 centred): avatar 88, name, two-line bio,
 * three numbers, and the button row. Messaging is Phase 7, so the message
 * button is greyed with "בקרוב" (Q5). The profile never shows gender.
 */
export function ProfileHeader({
  name,
  bio,
  avatarSrc,
  avatarPreset,
  avatar,
  counts,
  own = false,
  following = false,
  canFollow = true,
  onToggleFollow,
  onEdit,
  onCompose,
  onAbout,
  copy,
  soonLabel,
}: ProfileHeaderProps) {
  const s = resolveProfileHeaderStyle();
  const c = { ...personalCopy.profile, ...copy };
  return (
    <View style={s.container} testID="profile-header">
      {avatar ?? <Avatar src={avatarSrc} preset={avatarPreset} name={name} size={PROFILE_AVATAR_SIZE} />}
      <Text style={s.name}>{name}</Text>
      {/* An empty bio keeps its (zero-height) slot so the gaps match the lab. */}
      {bio ? (
        <Text style={s.bio} numberOfLines={2}>
          {bio}
        </Text>
      ) : (
        <View />
      )}
      <CountRow counts={counts} copy={copy} />
      <View style={s.buttons}>
        {own ? (
          <>
            <ProfileButton kind="secondary" icon="pencil" label={c.edit} onPress={onEdit} />
            <ProfileButton kind="secondary" narrow icon="plus" label={c.newPost} onPress={onCompose} />
          </>
        ) : (
          <>
            {following ? (
              <ProfileButton kind="secondary" icon="user-check" label={c.followingState} onPress={onToggleFollow} />
            ) : canFollow ? (
              <ProfileButton kind="primary" label={c.follow} onPress={onToggleFollow} />
            ) : null}
            <ProfileButton kind="disabled" narrow icon="comment" a11yLabel={c.messageA11y}>
              <SoonPill small label={soonLabel} />
            </ProfileButton>
          </>
        )}
        <ProfileButton kind="secondary" narrow label={c.about} onPress={onAbout} />
      </View>
    </View>
  );
}
