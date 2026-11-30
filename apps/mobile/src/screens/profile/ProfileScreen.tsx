import { useCallback, useEffect, useState } from "react";
import { BottomSheet, BlockSheetRow, ReportSheet, SheetRow, Toast, feedbackCopy, type ProfileTab } from "@safeplace/ui";
import { StatusBand } from "@/screens/feed/shell";
import type { ListCursor } from "@safeplace/api-client";
import type { PersonalApi } from "./api";
import { profileCopy } from "./copy";
import { useInteraction, usePersonalApi, usePostList, useToast } from "./hooks";
import { applyFollow, type TileVM } from "./model";
import { BlockConfirmSheet } from "./parts";
import { ProfileView, type ProfileLoad } from "./ProfileView";
import { usePostSheets, type PostListNav } from "./usePostSheets";

export interface ProfileNav extends PostListNav {
  back: () => void;
  openAbout: (userId: string) => void;
  openEdit: () => void;
  openCompose: () => void;
}

type ProfileSheet = { type: "menu" } | { type: "reportUser" } | { type: "block" };

const TOAST_MS = 3000;

/** Public profile container (05 §2): profile_card drives everything; the view renders its states. */
export function ProfileScreen({ targetId, nav }: { targetId: string; nav: ProfileNav }) {
  const getApi = usePersonalApi();
  const [api, setApi] = useState<PersonalApi | null>(null);
  const [load, setLoad] = useState<ProfileLoad>({ phase: "loading" });
  const [tab, setTab] = useState<ProfileTab>("posts");
  const [tiles, setTiles] = useState<TileVM[] | null>(null);
  const [sheet, setSheet] = useState<ProfileSheet | null>(null);
  const [reportChoice, setReportChoice] = useState<number | null>(null);
  const [reportDetails, setReportDetails] = useState("");
  const { toast, flash, hide } = useToast();
  const run = useInteraction(flash);

  const readCard = useCallback(async () => {
    const a = await getApi();
    setApi(a);
    const vm = await a.card(targetId);
    setLoad(vm ? { phase: "ready", profile: vm } : { phase: "unavailable" });
  }, [getApi, targetId]);

  const loadCard = useCallback(() => {
    setLoad({ phase: "loading" });
    readCard().catch(() => setLoad({ phase: "error" }));
  }, [readCard]);

  useEffect(loadCard, [loadCard]);

  const visible = load.phase === "ready";
  const loadPosts = useCallback(async (cursor: ListCursor | null) => (await getApi()).posts(targetId, cursor), [getApi, targetId]);
  const list = usePostList(visible ? loadPosts : null);

  useEffect(() => {
    if (!visible || tab !== "grid" || tiles !== null) return;
    getApi()
      .then((a) => a.grid(targetId, null))
      .then((page) => setTiles(page.items), () => setTiles([]));
  }, [visible, tab, tiles, getApi, targetId]);

  const becameUnavailable = () => {
    setLoad({ phase: "unavailable" });
    setTiles(null);
  };

  const posts = usePostSheets({ api, entries: list.state.entries, dispatch: list.dispatch, flash, nav, onBlocked: (id) => id === targetId && becameUnavailable() });

  const toggleFollow = async () => {
    if (load.phase !== "ready" || !api) return;
    const before = load.profile;
    const follow = !before.following;
    setLoad({ phase: "ready", profile: applyFollow(before, follow) });
    const ok = await run(
      () => (follow ? api.follow(targetId) : api.unfollow(targetId)),
      () => setLoad({ phase: "ready", profile: before })
    );
    // The database's answer replaces the optimistic one (counts, whether follow is still offered).
    if (ok) readCard().catch(() => undefined);
  };

  const name = load.phase === "ready" ? load.profile.name : "";
  const close = () => setSheet(null);

  const confirmBlock = async () => {
    close();
    if (api && (await run(() => api.block(targetId)))) {
      becameUnavailable();
      flash(profileCopy.block.toast(name));
    }
  };

  function renderSheet() {
    if (!sheet || !api) return null;
    if (sheet.type === "menu") {
      return (
        <BottomSheet title={name} onDismiss={close} testID="profile-menu">
          <SheetRow
            icon="flag"
            label={profileCopy.profileMenu.reportUser}
            onPress={() => {
              setReportChoice(null);
              setReportDetails("");
              setSheet({ type: "reportUser" });
            }}
          />
          <BlockSheetRow name={name} onPress={() => setSheet({ type: "block" })} />
        </BottomSheet>
      );
    }
    if (sheet.type === "block") return <BlockConfirmSheet name={name} onCancel={close} onConfirm={() => void confirmBlock()} />;
    return (
      <ReportSheet
        roomy
        title={profileCopy.reportUser.title}
        subtitle={profileCopy.reportUser.subtitle(name)}
        categories={profileCopy.reportUser.categories}
        value={reportChoice}
        onChange={setReportChoice}
        details={reportDetails}
        onDetailsChange={setReportDetails}
        onDismiss={close}
        onSubmit={() => {
          if (reportChoice === null) return;
          close();
          void run(() => api.reportUser(targetId, reportChoice, reportDetails)).then((ok) => ok && flash(feedbackCopy.reportSent));
        }}
      />
    );
  }

  return (
    <ProfileView
      statusBar={<StatusBand />}
      load={load}
      tab={tab}
      posts={list.state}
      tiles={tiles}
      postActions={posts.actions}
      now={Date.now()}
      onBack={nav.back}
      onMore={() => setSheet({ type: "menu" })}
      onRetry={loadCard}
      onRetryPosts={() => void list.reload()}
      onTab={setTab}
      onToggleFollow={() => void toggleFollow()}
      onAbout={() => nav.openAbout(targetId)}
      onEdit={nav.openEdit}
      onCompose={nav.openCompose}
      onPressTile={nav.openPost}
      onEndReached={() => void list.loadMore()}
      overlay={
        <>
          {renderSheet()}
          {posts.node}
          {toast ? <Toast message={toast} durationMs={TOAST_MS} onHide={hide} /> : null}
        </>
      }
    />
  );
}
