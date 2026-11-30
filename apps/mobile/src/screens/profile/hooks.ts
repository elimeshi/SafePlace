import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import * as Linking from "expo-linking";
import type { ListCursor } from "@safeplace/api-client";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/session/SessionProvider";
import { feedReducer, initialFeedState } from "@/screens/feed/reducer";
import type { FeedEntry } from "@/screens/feed/types";
import { useRestriction } from "@/screens/restriction/context";
import { createPersonalApi, type PersonalApi } from "./api";
import { profileCopy } from "./copy";
import type { Paged } from "./model";

/** One api per screen mount (the viewer context is a snapshot); a failed build is retried on the next call. */
export function usePersonalApi(): () => Promise<PersonalApi> {
  const { user } = useSession();
  const ref = useRef<Promise<PersonalApi> | null>(null);
  return useCallback(() => {
    ref.current ??= createPersonalApi(supabase, user?.id ?? "", process.env.EXPO_PUBLIC_WEB_BASE_URL ?? Linking.createURL("/")).catch((e) => {
      ref.current = null;
      throw e;
    });
    return ref.current;
  }, [user?.id]);
}

/** A transient toast message (lab `.toast`). */
export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  return { toast, flash: setToast, hide: useCallback(() => setToast(null), []) };
}

/**
 * Runs an interaction write (follow, unfollow, block, …). A suspended account may
 * interact, so a refusal is mapped through the restriction module first (a ban
 * or a new restriction opens the blocked sheet); anything else is a generic toast.
 */
export function useInteraction(flash: (m: string) => void) {
  const { handleWriteError } = useRestriction();
  return useCallback(
    async (write: () => Promise<void>, onFail?: () => void): Promise<boolean> => {
      try {
        await write();
        return true;
      } catch (e) {
        onFail?.();
        if (!(await handleWriteError(e, "interaction"))) flash(profileCopy.failed);
        return false;
      }
    },
    [flash, handleWriteError]
  );
}

const toFeedCursor = (c: ListCursor | null) => (c ? { key: c.at, id: c.id } : null);

/**
 * A newest-first list of posts (saved, a profile's posts tab) on the feed's
 * reducer: like / save / remove-author / notice actions behave as in the feed.
 * `initial` seeds a dev fixture and skips the first load.
 */
export function usePostList(load: ((cursor: ListCursor | null) => Promise<Paged<FeedEntry>>) | null, initial?: FeedEntry[]) {
  const [state, dispatch] = useReducer(feedReducer, "", (seed) =>
    initial ? { ...initialFeedState(seed), phase: "ready" as const, entries: initial, end: true } : initialFeedState(seed)
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const reload = useCallback(async () => {
    if (!load) return;
    dispatch({ type: "refreshStart", seed: "" });
    try {
      const page = await load(null);
      dispatch({ type: "loaded", seed: "", entries: page.items, cursor: toFeedCursor(page.cursor) });
    } catch {
      dispatch({ type: "failed" });
    }
  }, [load]);

  useEffect(() => {
    if (!initial) void reload();
  }, [reload]);

  const loadMore = useCallback(async () => {
    const s = stateRef.current;
    if (!load || s.phase !== "ready" || s.end || s.loadingMore || !s.cursor) return;
    dispatch({ type: "moreStart" });
    try {
      const page = await load({ at: s.cursor.key, id: s.cursor.id });
      dispatch({ type: "moreLoaded", entries: page.items, cursor: toFeedCursor(page.cursor) });
    } catch {
      dispatch({ type: "moreFailed" });
    }
  }, [load]);

  return { state, dispatch, reload, loadMore };
}
