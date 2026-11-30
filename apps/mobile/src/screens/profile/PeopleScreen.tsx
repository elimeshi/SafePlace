import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { FlatList, View } from "react-native";
import { NoteBanner, PeopleRow, Toast } from "@safeplace/ui";
import type { FollowListKind, ListCursor } from "@safeplace/api-client";
import { StatusBand } from "@/screens/feed/shell";
import { profileCopy } from "./copy";
import { useInteraction, usePersonalApi, useToast } from "./hooks";
import type { PersonVM } from "./model";
import { PeopleSkeleton, QuietEmpty, RetryEmpty, Screen, TopBar, avatarProps } from "./parts";

export interface PeopleViewProps {
  statusBar?: ReactNode;
  kind: FollowListKind;
  /** null while loading. */
  people: PersonVM[] | null;
  failed?: boolean;
  onBack?: () => void;
  onRetry?: () => void;
  onOpen?: (userId: string) => void;
  onUnfollow?: (userId: string) => void;
  onEndReached?: () => void;
  overlay?: ReactNode;
}

/**
 * My following / my followers (05 §3.1.6, decision 2; lab `following`,
 * `followers`, `peopleEmpty`). The caller's own lists only (invariant #5);
 * following rows can be unfollowed, followers cannot be removed.
 */
export function PeopleView(p: PeopleViewProps) {
  const c = profileCopy.people;
  const title = p.kind === "following" ? profileCopy.me.following : profileCopy.me.followers;
  const empty = p.people?.length === 0;
  const emptyCopy = p.kind === "following" ? c.emptyFollowing : c.emptyFollowers;
  let body: ReactNode;
  if (p.failed) {
    const e = profileCopy.listError;
    body = <RetryEmpty title={e.title} message={e.message} action={e.action} onRetry={p.onRetry} paddingTop={90} />;
  } else if (p.people === null) body = <PeopleSkeleton />;
  else if (empty) body = <QuietEmpty icon="users" title={emptyCopy.title} message={emptyCopy.message} paddingTop={90} />;
  else {
    body = (
      <FlatList
        data={p.people}
        keyExtractor={(x) => x.userId}
        ListHeaderComponent={<NoteBanner icon="lock" text={c.note} />}
        renderItem={({ item, index }) => {
          const a = avatarProps(item.avatar);
          return (
            <PeopleRow
              name={item.name}
              subtitle={item.subtitle}
              avatarSrc={a.src}
              avatarPreset={a.preset}
              avatarSlot={a.slot}
              divider={index > 0}
              actionLabel={p.kind === "following" ? c.unfollow : undefined}
              onAction={() => p.onUnfollow?.(item.userId)}
              onPress={() => p.onOpen?.(item.userId)}
              testID={`person-${item.userId}`}
            />
          );
        }}
        onEndReached={p.onEndReached}
        onEndReachedThreshold={0.6}
        testID="people-list"
      />
    );
  }
  return (
    <Screen statusBar={p.statusBar} white={empty || p.failed} overlay={p.overlay}>
      <TopBar title={title} onBack={p.onBack} />
      <View style={{ flex: 1 }}>{body}</View>
    </Screen>
  );
}

export function PeopleScreen({ kind, onBack, openUser }: { kind: FollowListKind; onBack: () => void; openUser: (userId: string) => void }) {
  const getApi = usePersonalApi();
  const [people, setPeople] = useState<PersonVM[] | null>(null);
  const [failed, setFailed] = useState(false);
  const cursor = useRef<ListCursor | null>(null);
  const loadingMore = useRef(false);
  const { toast, flash, hide } = useToast();
  const run = useInteraction(flash);

  const read = useCallback(() => {
    setFailed(false);
    setPeople(null);
    getApi()
      .then((a) => a.people(kind, null))
      .then(
        (page) => {
          cursor.current = page.cursor;
          setPeople(page.items);
        },
        () => setFailed(true)
      );
  }, [getApi, kind]);
  useEffect(read, [read]);

  const loadMore = async () => {
    if (!cursor.current || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await (await getApi()).people(kind, cursor.current);
      cursor.current = page.cursor;
      setPeople((prev) => [...(prev ?? []), ...page.items.filter((x) => !prev?.some((y) => y.userId === x.userId))]);
    } catch {
      // The next scroll retries.
    } finally {
      loadingMore.current = false;
    }
  };

  const unfollow = async (userId: string) => {
    const before = people;
    setPeople((prev) => prev?.filter((x) => x.userId !== userId) ?? prev);
    const api = await getApi();
    await run(() => api.unfollow(userId), () => setPeople(before));
  };

  return (
    <PeopleView
      statusBar={<StatusBand />}
      kind={kind}
      people={people}
      failed={failed}
      onBack={onBack}
      onRetry={read}
      onOpen={openUser}
      onUnfollow={(id) => void unfollow(id)}
      onEndReached={() => void loadMore()}
      overlay={toast ? <Toast message={toast} durationMs={3000} onHide={hide} /> : null}
    />
  );
}
