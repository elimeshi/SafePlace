import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { Icon, assistant, lh, rubik } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { StatusBand } from "@/screens/feed/shell";
import { profileCopy } from "./copy";
import { usePersonalApi } from "./hooks";
import { memberSinceLabel } from "./model";
import { QuietEmpty, RetryEmpty, Screen, TopBar, UserAvatar } from "./parts";
import type { ProfileLoad } from "./ProfileView";

/** About (05 §2.4, decision 11; lab `about`): the full bio and "member since". No other fields until backlog §I. */
export function AboutView({ statusBar, load, onBack, onRetry }: { statusBar?: ReactNode; load: ProfileLoad; onBack?: () => void; onRetry?: () => void }) {
  const c = profileCopy.profile;
  let body: ReactNode = null;
  if (load.phase === "unavailable") body = <QuietEmpty icon="user" title={c.unavailable.title} message={c.unavailable.message} paddingTop={150} />;
  else if (load.phase === "error") body = <RetryEmpty title={c.error.title} message={c.error.message} action={c.error.action} onRetry={onRetry} paddingTop={140} />;
  else if (load.phase === "ready") {
    const v = load.profile;
    body = (
      <ScrollView>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 18 }}>
          <UserAvatar avatar={v.avatar} name={v.name} size={54} />
          <Text style={{ ...rubik(18), color: theme.colors.ink900 }}>{v.name}</Text>
        </View>
        {v.bio ? (
          <Text style={{ ...assistant(16), lineHeight: lh(16, 1.7), color: theme.colors.ink900, paddingHorizontal: 18, paddingBottom: 18 }}>{v.bio}</Text>
        ) : null}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            marginHorizontal: 18,
            paddingTop: 14,
            borderTopWidth: 1,
            borderTopColor: theme.colors.ink100,
          }}
        >
          <Icon name="calendar" size={18} color={theme.colors.ink500} />
          <Text style={{ ...assistant(14.5), color: theme.colors.ink500 }}>{memberSinceLabel(v.memberSince)}</Text>
        </View>
      </ScrollView>
    );
  }
  return (
    <Screen statusBar={statusBar} white>
      <TopBar title={profileCopy.about.title} onBack={onBack} />
      {body}
    </Screen>
  );
}

export function AboutScreen({ targetId, onBack }: { targetId: string; onBack: () => void }) {
  const getApi = usePersonalApi();
  const [load, setLoad] = useState<ProfileLoad>({ phase: "loading" });
  const read = useCallback(() => {
    setLoad({ phase: "loading" });
    getApi()
      .then((a) => a.card(targetId))
      .then((vm) => setLoad(vm ? { phase: "ready", profile: vm } : { phase: "unavailable" }), () => setLoad({ phase: "error" }));
  }, [getApi, targetId]);
  useEffect(read, [read]);
  return <AboutView statusBar={<StatusBand />} load={load} onBack={onBack} onRetry={read} />;
}
