import type { ReactNode } from "react";
import { FlatList, View } from "react-native";
import { PhotoGrid, POST_SEPARATOR, ProfileHeader, ProfileTabs, Skeleton, type ProfileTab } from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { FeedPost, type FeedPostActions } from "@/screens/feed/FeedPost";
import { fixtureMediaSlot } from "@/screens/feed/fixtures";
import type { FeedEntry } from "@/screens/feed/types";
import { profileCopy } from "./copy";
import { firstName, type ProfileVM, type TileVM } from "./model";
import { QuietEmpty, RetryEmpty, Screen, TopBar, UserAvatar, cardAuthorAvatar } from "./parts";

export type ProfileLoad = { phase: "loading" } | { phase: "error" } | { phase: "unavailable" } | { phase: "ready"; profile: ProfileVM };

export interface ProfilePostsState {
  phase: "loading" | "ready" | "error";
  entries: FeedEntry[];
  noticeDismissed: readonly string[];
}

export interface ProfileViewProps {
  statusBar?: ReactNode;
  load: ProfileLoad;
  tab: ProfileTab;
  /** null: not requested yet (nothing under the tabs). */
  posts: ProfilePostsState | null;
  /** null while the grid loads. */
  tiles: TileVM[] | null;
  postActions: FeedPostActions;
  now: number;
  onBack?: () => void;
  onMore?: () => void;
  onRetry?: () => void;
  onRetryPosts?: () => void;
  onTab?: (tab: ProfileTab) => void;
  onToggleFollow?: () => void;
  onAbout?: () => void;
  onEdit?: () => void;
  onCompose?: () => void;
  onPressTile?: (postId: string) => void;
  onEndReached?: () => void;
  /** Sheets and the toast, anchored to the whole screen. */
  overlay?: ReactNode;
}

const c = profileCopy.profile;

/**
 * Public profile (05 §2, lab `profile*`): header, posts / photos tabs, and the
 * loading, error and unavailable states. "Unavailable" is one identical screen
 * for blocked, banned, deleted and unknown users — no name, no hint which.
 */
export function ProfileView(p: ProfileViewProps) {
  const { load } = p;
  if (load.phase !== "ready") {
    return (
      <Screen statusBar={p.statusBar} white={load.phase !== "loading"} overlay={p.overlay}>
        <TopBar title="" onBack={p.onBack} />
        {load.phase === "loading" ? (
          <ProfileSkeleton />
        ) : load.phase === "unavailable" ? (
          <QuietEmpty icon="user" title={c.unavailable.title} message={c.unavailable.message} paddingTop={150} />
        ) : (
          <RetryEmpty title={c.error.title} message={c.error.message} action={c.error.action} onRetry={p.onRetry} paddingTop={140} />
        )}
      </Screen>
    );
  }

  const v = load.profile;
  const author = cardAuthorAvatar(v.avatar);
  const postsTab = p.tab === "posts";
  const posts = p.posts;
  const empty = postsTab ? posts?.phase === "ready" && posts.entries.length === 0 : p.tiles !== null && p.tiles.length === 0;

  const header = (
    <>
      <ProfileHeader
        name={v.name}
        bio={v.bio}
        avatar={<UserAvatar avatar={v.avatar} name={v.name} size={88} />}
        counts={v.counts}
        own={v.isSelf}
        following={v.following}
        canFollow={v.canFollow}
        onToggleFollow={p.onToggleFollow}
        onEdit={p.onEdit}
        onCompose={p.onCompose}
        onAbout={p.onAbout}
      />
      <ProfileTabs value={p.tab} onChange={p.onTab} />
      {postsTab && posts && posts.entries.length > 0 ? <View style={{ height: 12, backgroundColor: theme.colors.surface }} /> : null}
    </>
  );

  let footer: ReactNode = null;
  if (postsTab) {
    if (!posts) footer = null;
    else if (posts.phase === "loading") footer = <PostSkeleton />;
    else if (posts.phase === "error") footer = <RetryEmpty title={c.error.title} message={c.error.message} action={c.error.action} onRetry={p.onRetryPosts} paddingTop={34} />;
    else if (empty) {
      footer = (
        <QuietEmpty icon="list" title={c.emptyPosts.title} message={v.isSelf ? c.emptyPosts.ownMessage : c.emptyPosts.message(firstName(v.name))} paddingTop={34} />
      );
    }
  } else if (p.tiles === null) footer = null;
  else if (empty) footer = <QuietEmpty icon="grid" title={c.emptyGrid} message="" paddingTop={34} />;
  else {
    footer = (
      <PhotoGrid
        tiles={p.tiles.map((t) => ({ key: t.postId, uri: t.uri, slot: fixtureMediaSlot(t.uri) ?? undefined }))}
        onPressTile={p.onPressTile}
      />
    );
  }

  return (
    <Screen statusBar={p.statusBar} white={empty} overlay={p.overlay}>
      <TopBar title={v.name} onBack={p.onBack} onMore={v.isSelf ? undefined : p.onMore} />
      <FlatList
        data={postsTab && posts?.phase === "ready" ? posts.entries : []}
        keyExtractor={(e) => e.item.id}
        renderItem={({ item }) => (
          <FeedPost
            entry={item}
            noticeDismissed={posts?.noticeDismissed ?? []}
            actions={p.postActions}
            now={p.now}
            authorAvatar={item.item.authorId === v.id ? author : undefined}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: POST_SEPARATOR }} />}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        onEndReached={p.onEndReached}
        onEndReachedThreshold={0.6}
        testID="profile-list"
      />
    </Screen>
  );
}

/** Lab `profileLoading`: header blocks, tabs, one post skeleton (static under reduced motion). */
function ProfileSkeleton() {
  return (
    <View>
      <View style={{ backgroundColor: theme.colors.surface, paddingTop: 12, paddingHorizontal: 18, paddingBottom: 16, alignItems: "center", gap: 7 }}>
        <Skeleton width={88} height={88} radius={44} />
        <Skeleton width={140} height={18} />
        <Skeleton width={260} height={13} />
        <Skeleton width={220} height={13} />
        <View style={{ alignSelf: "stretch", marginTop: 10 }}>
          <Skeleton height={40} radius={14} />
        </View>
      </View>
      <ProfileTabs value="posts" />
      <PostSkeleton />
    </View>
  );
}

/** The 5a lab's `.skc` in a flat feed (12px white above). */
function PostSkeleton() {
  return (
    <View style={{ backgroundColor: theme.colors.surface, paddingTop: 12 }}>
      <View style={{ paddingVertical: 15, paddingHorizontal: 16, gap: 10 }}>
        <View style={{ flexDirection: "row", gap: 11 }}>
          <Skeleton width={42} height={42} radius={21} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width={120} height={14} />
            <Skeleton width={70} height={12} />
          </View>
        </View>
        <Skeleton height={13} />
        <Skeleton width="80%" height={13} />
        <Skeleton height={150} radius={14} />
      </View>
    </View>
  );
}
