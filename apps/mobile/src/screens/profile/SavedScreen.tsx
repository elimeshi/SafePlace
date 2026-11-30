import { useCallback, useState, type ReactNode } from "react";
import { FlatList, View } from "react-native";
import { POST_SEPARATOR, SkeletonPostCard, Toast } from "@safeplace/ui";
import type { ListCursor } from "@safeplace/api-client";
import { theme } from "@/lib/theme";
import { FeedPost, type FeedPostActions } from "@/screens/feed/FeedPost";
import { StatusBand } from "@/screens/feed/shell";
import type { FeedEntry } from "@/screens/feed/types";
import type { PersonalApi } from "./api";
import { profileCopy } from "./copy";
import { usePersonalApi, usePostList, useToast } from "./hooks";
import { QuietEmpty, RetryEmpty, Screen, TopBar } from "./parts";
import { usePostSheets, type PostListNav } from "./usePostSheets";

export interface SavedViewProps {
  statusBar?: ReactNode;
  phase: "loading" | "ready" | "error";
  entries: FeedEntry[];
  noticeDismissed: readonly string[];
  actions: FeedPostActions;
  now: number;
  onBack?: () => void;
  onRetry?: () => void;
  onEndReached?: () => void;
  overlay?: ReactNode;
}

/** Saved posts (05 §3.1.4; lab `saved`, `savedEmpty`): newest saved first; a post that became invisible is already dropped by the database. */
export function SavedView(p: SavedViewProps) {
  const empty = p.phase === "ready" && p.entries.length === 0;
  let body: ReactNode;
  if (p.phase === "error") {
    const e = profileCopy.listError;
    body = <RetryEmpty title={e.title} message={e.message} action={e.action} onRetry={p.onRetry} paddingTop={90} />;
  } else if (p.phase === "loading") {
    body = (
      <View style={{ gap: POST_SEPARATOR }}>
        <SkeletonPostCard media />
        <SkeletonPostCard />
      </View>
    );
  } else if (empty) {
    const e = profileCopy.saved.empty;
    body = <QuietEmpty icon="bookmark" title={e.title} message={e.message} paddingTop={90} />;
  } else {
    body = (
      <FlatList
        data={p.entries}
        keyExtractor={(e) => e.item.id}
        renderItem={({ item }) => <FeedPost entry={item} noticeDismissed={p.noticeDismissed} actions={p.actions} now={p.now} />}
        ItemSeparatorComponent={() => <View style={{ height: POST_SEPARATOR }} />}
        ListHeaderComponent={<View style={{ height: 12, backgroundColor: theme.colors.surface }} />}
        onEndReached={p.onEndReached}
        onEndReachedThreshold={0.6}
        testID="saved-list"
      />
    );
  }
  return (
    <Screen statusBar={p.statusBar} white={empty || p.phase === "error"} overlay={p.overlay}>
      <TopBar title={profileCopy.me.saved} onBack={p.onBack} />
      {body}
    </Screen>
  );
}

export function SavedScreen({ onBack, nav }: { onBack: () => void; nav: PostListNav }) {
  const getApi = usePersonalApi();
  const [api, setApi] = useState<PersonalApi | null>(null);
  const load = useCallback(
    async (cursor: ListCursor | null) => {
      const a = await getApi();
      setApi(a);
      return a.saved(cursor);
    },
    [getApi]
  );
  const list = usePostList(load);
  const { toast, flash, hide } = useToast();
  const sheets = usePostSheets({ api, entries: list.state.entries, dispatch: list.dispatch, flash, nav });

  return (
    <SavedView
      statusBar={<StatusBand />}
      phase={list.state.phase}
      entries={list.state.entries}
      noticeDismissed={list.state.noticeDismissed}
      actions={sheets.actions}
      now={Date.now()}
      onBack={onBack}
      onRetry={() => void list.reload()}
      onEndReached={() => void list.loadMore()}
      overlay={
        <>
          {sheets.node}
          {toast ? <Toast message={toast} durationMs={3000} onHide={hide} /> : null}
        </>
      }
    />
  );
}
