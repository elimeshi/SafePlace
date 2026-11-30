import { useCallback, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Icon, SettingsGroup, SettingsRow, Skeleton, assistant, rubik, useDirection } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { useSession } from "@/session/SessionProvider";
import { StatusBand } from "@/screens/feed/shell";
import { profileCopy } from "./copy";
import { usePersonalApi } from "./hooks";
import type { AvatarVM } from "./model";
import { UserAvatar } from "./parts";

export interface MeData {
  name: string;
  avatar: AvatarVM;
  saved: number | null;
  following: number;
  followers: number;
}

export interface MeViewProps {
  statusBar?: ReactNode;
  /** null while loading. */
  me: MeData | null;
  failed?: boolean;
  onRetry?: () => void;
  onViewProfile?: () => void;
  onSaved?: () => void;
  onFollowing?: () => void;
  onFollowers?: () => void;
  onSettings?: () => void;
}

const c = profileCopy.me;

/**
 * The personal area (05 §3.1, lab `me`): the six sections in spec order. Inbox
 * (Phase 7), Family Spaces and my groups (5b) are greyed "בקרוב" rows so the
 * layout never reshuffles. Every number is the viewer's own.
 */
export function MeView(p: MeViewProps) {
  const dir = useDirection();
  const me = p.me;
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {p.statusBar}
      <View style={{ paddingTop: 4, paddingHorizontal: 18, paddingBottom: 10 }}>
        <Text style={{ ...rubik(24), color: theme.colors.ink900 }} accessibilityRole="header">
          {c.title}
        </Text>
      </View>
      <ScrollView style={{ flex: 1 }}>
        <Pressable
          accessibilityRole="button"
          onPress={p.failed ? p.onRetry : p.onViewProfile}
          disabled={!me && !p.failed}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            marginBottom: 12,
            paddingVertical: 14,
            paddingHorizontal: 20,
            backgroundColor: theme.colors.surface,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.ink100,
          }}
          testID="me-head"
        >
          {me ? <UserAvatar avatar={me.avatar} name={me.name} size={60} /> : <Skeleton width={60} height={60} radius={30} />}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            {me ? (
              <Text style={{ ...rubik(18), color: theme.colors.ink900 }} numberOfLines={1}>
                {me.name}
              </Text>
            ) : p.failed ? (
              <Text style={{ ...rubik(18), color: theme.colors.ink900 }}>{profileCopy.profile.error.title}</Text>
            ) : (
              <Skeleton width={120} height={18} />
            )}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Text style={{ ...assistant(13.5, 700), color: theme.colors.primary }}>{p.failed ? profileCopy.profile.error.action : c.viewPublic}</Text>
              <Icon name={dir === "rtl" ? "chevron-left" : "chevron-right"} size={15} color={theme.colors.primary} />
            </View>
          </View>
        </Pressable>
        <SettingsGroup>
          <SettingsRow icon="mail" title={c.inbox} soon />
          <SettingsRow icon="family" title={c.familySpaces} soon />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsRow icon="bookmark" title={c.saved} value={me?.saved ?? undefined} onPress={p.onSaved} testID="me-saved" />
          <SettingsRow icon="users" title={c.myGroups} soon />
        </SettingsGroup>
        <SettingsGroup title={c.people}>
          <SettingsRow icon="user" title={c.following} value={me?.following} onPress={p.onFollowing} testID="me-following" />
          <SettingsRow icon="users" title={c.followers} value={me?.followers} onPress={p.onFollowers} testID="me-followers" />
        </SettingsGroup>
        <SettingsGroup>
          <SettingsRow icon="settings" title={c.settings} onPress={p.onSettings} testID="me-settings" />
        </SettingsGroup>
      </ScrollView>
    </View>
  );
}

export interface MeNav {
  openProfile: (userId: string) => void;
  openSaved: () => void;
  openPeople: (kind: "following" | "followers") => void;
  openSettings: () => void;
}

/** The Profile tab: reads the viewer's own card (and saved count) each time the tab gains focus. */
export function MeScreen({ nav }: { nav: MeNav }) {
  const { user } = useSession();
  const userId = user?.id ?? "";
  const getApi = usePersonalApi();
  const [me, setMe] = useState<MeData | null>(null);
  const [failed, setFailed] = useState(false);

  const read = useCallback(() => {
    setFailed(false);
    let live = true;
    (async () => {
      const api = await getApi();
      const [card, saved] = await Promise.all([api.card(userId), api.savedCount().catch(() => null)]);
      if (!card) throw new Error("own profile unavailable");
      if (live) setMe({ name: card.name, avatar: card.avatar, saved, following: card.counts.following, followers: card.counts.followers });
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [getApi, userId]);

  useFocusEffect(read);

  return (
    <MeView
      statusBar={<StatusBand />}
      me={me}
      failed={failed && !me}
      onRetry={read}
      onViewProfile={() => nav.openProfile(userId)}
      onSaved={nav.openSaved}
      onFollowing={() => nav.openPeople("following")}
      onFollowers={() => nav.openPeople("followers")}
      onSettings={nav.openSettings}
    />
  );
}
