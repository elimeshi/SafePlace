import { useCallback, useMemo, useRef, useState, type Dispatch } from "react";
import * as Clipboard from "expo-clipboard";
import { OwnPostMenuSheet, PostMenuSheet, ReportSheet, feedbackCopy } from "@safeplace/ui";
import type { FeedPostActions } from "@/screens/feed/FeedPost";
import type { FeedAction } from "@/screens/feed/reducer";
import type { FeedEntry } from "@/screens/feed/types";
import type { PersonalApi } from "./api";
import { profileCopy } from "./copy";
import { useInteraction } from "./hooks";
import { postMenuFor } from "./model";
import { BlockConfirmSheet } from "./parts";

export type ListSheet =
  | { type: "menu"; id: string }
  | { type: "report"; id: string }
  | { type: "block"; userId: string; name: string };

export interface PostListNav {
  openPost: (postId: string) => void;
  openUser: (userId: string) => void;
  openSource: (entry: FeedEntry) => void;
}

/**
 * The "…" menu, report and block flows of a list of posts outside the feed
 * (saved posts, a profile's posts tab), plus the card actions. Block confirms
 * with 07 §7.3's copy, then drops the user's posts from the list at once and
 * toasts "<name> נחסם"; the database hides them from every later read.
 */
export function usePostSheets(o: {
  api: PersonalApi | null;
  entries: readonly FeedEntry[];
  dispatch: Dispatch<FeedAction>;
  flash: (message: string) => void;
  nav: PostListNav;
  /** After a block went through (the profile turns unavailable). */
  onBlocked?: (userId: string) => void;
  /** Dev fixtures: the sheet open on first render. */
  initial?: ListSheet;
}) {
  const { api, dispatch, flash, nav } = o;
  const [sheet, setSheet] = useState<ListSheet | null>(o.initial ?? null);
  const [reportChoice, setReportChoice] = useState<number | null>(null);
  const [reportDetails, setReportDetails] = useState("");
  const run = useInteraction(flash);
  const entriesRef = useRef(o.entries);
  entriesRef.current = o.entries;
  const entryOf = (id: string) => entriesRef.current.find((e) => e.item.id === id);
  const close = useCallback(() => setSheet(null), []);

  const toggle = useCallback(
    (postId: string, kind: "toggleLike" | "toggleSave") => {
      const st = entriesRef.current.find((e) => e.item.id === postId)?.item.stats;
      if (!api || !st) return;
      dispatch({ type: kind, postId });
      const write = kind === "toggleLike" ? () => api.setLiked(postId, !st.viewerLiked) : () => api.setSaved(postId, !st.viewerSaved);
      void run(write, () => dispatch({ type: kind, postId }));
    },
    [api, dispatch, run]
  );

  const actions: FeedPostActions = useMemo(
    () => ({
      open: nav.openPost,
      openAuthor: nav.openUser,
      openSource: nav.openSource,
      more: (e) => setSheet({ type: "menu", id: e.item.id }),
      like: (id) => toggle(id, "toggleLike"),
      save: (id) => toggle(id, "toggleSave"),
      // The share sheet (group targets, links) lives on the single-post screen.
      share: (e) => nav.openPost(e.item.id),
      dismissNotice: (postId) => dispatch({ type: "dismissNotice", postId }),
      removeMedia: (e) => {
        const m = e.item.media[0];
        if (api && m) void run(() => api.removeMedia(m.id)).then((ok) => ok && dispatch({ type: "mediaRemoved", postId: e.item.id, mediaId: m.id }));
      },
      resignMedia: (mediaId) => api?.resignMedia(mediaId) ?? Promise.resolve(null),
      appeal: (e) => {
        const m = e.uploaderMedia?.find((u) => u.state === "filtered_for_some_viewers");
        if (api && m) void run(() => api.appeal(m.id)).then((ok) => ok && dispatch({ type: "dismissNotice", postId: e.item.id }));
      },
    }),
    [api, dispatch, nav, run, toggle]
  );

  const confirmBlock = async (userId: string, name: string) => {
    close();
    if (!api) return;
    if (await run(() => api.block(userId))) {
      dispatch({ type: "removeAuthor", authorId: userId, onlySuggested: false });
      flash(profileCopy.block.toast(name));
      o.onBlocked?.(userId);
    }
  };

  function render() {
    if (!sheet || !api) return null;
    if (sheet.type === "block") {
      return <BlockConfirmSheet name={sheet.name} onCancel={close} onConfirm={() => void confirmBlock(sheet.userId, sheet.name)} />;
    }
    const e = entryOf(sheet.id);
    if (!e) return null;
    if (sheet.type === "report") {
      return (
        <ReportSheet
          value={reportChoice}
          onChange={setReportChoice}
          details={reportDetails}
          onDetailsChange={setReportDetails}
          onDismiss={close}
          onSubmit={() => {
            if (reportChoice === null) return;
            close();
            void run(() => api.reportPost(e.item.id, reportChoice, reportDetails)).then((ok) => ok && flash(feedbackCopy.reportSent));
          }}
        />
      );
    }
    const kind = postMenuFor(e, api.viewer.userId);
    const link = api.copyLinkFor(e.item);
    const copyLink = () => {
      close();
      if (link) void Clipboard.setStringAsync(link);
    };
    const save = () => {
      close();
      toggle(e.item.id, "toggleSave");
    };
    if (kind.own) return <OwnPostMenuSheet saved={kind.saved} canCopyLink={link !== null} onDismiss={close} onSave={save} onCopyLink={copyLink} />;
    return (
      <PostMenuSheet
        variant={kind.variant}
        saved={kind.saved}
        authorName={e.authorName}
        canCopyLink={link !== null}
        onDismiss={close}
        onSave={save}
        onCopyLink={copyLink}
        onMuteAuthor={() => {
          close();
          void run(() => api.mute(e.item.authorId)).then((ok) => ok && dispatch({ type: "removeAuthor", authorId: e.item.authorId, onlySuggested: false }));
        }}
        onReport={() => {
          setReportChoice(null);
          setReportDetails("");
          setSheet({ type: "report", id: e.item.id });
        }}
        onBlock={() => setSheet({ type: "block", userId: e.item.authorId, name: e.authorName })}
      />
    );
  }

  return { sheet, setSheet, actions, node: render() };
}
