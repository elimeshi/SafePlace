import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Avatar, ConfirmSheet, EmptyState, Icon, Skeleton, arrowNames, rubik, useDirection, type IconName, type PostCardAuthor } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { fixtureMediaSlot } from "@/screens/feed/fixtures";
import { profileCopy } from "./copy";
import type { AvatarVM } from "./model";

/** Lab `.screen` minus the status bar: the band is passed in (StatusBand in the app, the mock in the Gallery). */
export function Screen({ statusBar, children, overlay, white = false }: { statusBar?: ReactNode; children: ReactNode; overlay?: ReactNode; white?: boolean }) {
  return (
    <View style={{ flex: 1, position: "relative", backgroundColor: theme.colors.background }}>
      {statusBar}
      <View style={{ flex: 1, overflow: "hidden", ...(white ? { backgroundColor: theme.colors.surface } : null) }}>{children}</View>
      {overlay}
    </View>
  );
}

/** Lab `.topbar`: back, an ellipsised title, an optional end action ("⋯"). */
export function TopBar({ title, onBack, onMore }: { title: string; onBack?: () => void; onMore?: () => void }) {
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
      <IconButton icon={arrowNames(dir).back} label={profileCopy.profile.backA11y} onPress={onBack} />
      <Text style={{ ...rubik(16.5), color: theme.colors.ink900, flex: 1, minWidth: 0 }} numberOfLines={1}>
        {title}
      </Text>
      {onMore ? <IconButton icon="more-horizontal" label={profileCopy.profile.moreA11y} onPress={onMore} /> : null}
    </View>
  );
}

function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name={icon} size={22} color={theme.colors.ink700} />
    </Pressable>
  );
}

/** A resolved avatar; `fixture:<scene>` urls draw the lab's abstract stand-in (dev only). */
export function UserAvatar({ avatar, name, size }: { avatar: AvatarVM; name: string; size: number }) {
  return <Avatar {...avatarProps(avatar)} name={name} size={size} />;
}

export function avatarProps(avatar: AvatarVM): { src?: string; preset: number | null; slot?: ReactNode } {
  const slot = fixtureMediaSlot(avatar.uri);
  return { src: slot ? undefined : (avatar.uri ?? undefined), preset: avatar.preset, slot: slot ?? undefined };
}

/** The same avatar on a post card's author line. */
export function cardAuthorAvatar(avatar: AvatarVM): Omit<PostCardAuthor, "name"> {
  const a = avatarProps(avatar);
  return { avatar: a.src, avatarPreset: a.preset, avatarSlot: a.slot };
}

/** Lab `.empty` without an action (comingSoon is the action-less anatomy; icon and copy are overridden). */
export function QuietEmpty({ icon, title, message, paddingTop }: { icon: IconName; title: string; message: string; paddingTop: number }) {
  return <EmptyState variant="comingSoon" icon={icon} title={title} message={message} paddingTop={paddingTop} />;
}

/** A load failure with a primary "try again" (lab `profileError`). */
export function RetryEmpty({ title, message, action, onRetry, paddingTop }: { title: string; message: string; action: string; onRetry?: () => void; paddingTop: number }) {
  return <EmptyState variant="empty" icon="wifi-off" title={title} message={message} actionLabel={action} onAction={onRetry} paddingTop={paddingTop} />;
}

/** 07 §7.3 block confirm (lab `blockConfirm`): red ban disc, "חסימה" in danger, "ביטול" secondary. */
export function BlockConfirmSheet({ name, onConfirm, onCancel }: { name: string; onConfirm?: () => void; onCancel?: () => void }) {
  const c = profileCopy.block;
  return (
    <ConfirmSheet
      icon={{ name: "ban", tone: "danger" }}
      title={c.title(name)}
      body={c.body(name)}
      actions={[
        { label: c.confirm, variant: "danger", onPress: onConfirm, testID: "block-confirm" },
        { label: c.cancel, variant: "secondary", onPress: onCancel, testID: "block-cancel" },
      ]}
      onDismiss={onCancel}
      testID="block-confirm-sheet"
    />
  );
}

/** Loading rows of a people list (not in the lab; reduced motion makes them static). */
export function PeopleSkeleton() {
  return (
    <View style={{ backgroundColor: theme.colors.surface }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingHorizontal: 18 }}>
          <Skeleton width={46} height={46} radius={23} />
          <View style={{ flex: 1, gap: 7 }}>
            <Skeleton width="40%" height={13} />
            <Skeleton width="60%" height={11} />
          </View>
        </View>
      ))}
    </View>
  );
}
