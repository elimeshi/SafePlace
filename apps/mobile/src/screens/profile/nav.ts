import { useMemo } from "react";
import { useRouter, type Href } from "expo-router";
import type { FollowListKind } from "@safeplace/api-client";
import type { FeedEntry } from "@/screens/feed/types";
import { useRestriction } from "@/screens/restriction/context";

/**
 * Every route the personal-area / profile screens open. Opaque pushes, as in the
 * feed: typed routes are generated per build, and /settings, /edit-profile,
 * /compose belong to other screens.
 */
export function useProfileNav() {
  const router = useRouter();
  const restriction = useRestriction();
  return useMemo(() => {
    const go = (path: string) => router.push(path as Href);
    return {
      back: () => (router.canGoBack() ? router.back() : router.replace("/" as Href)),
      openPost: (postId: string) => go(`/post/${postId}`),
      openUser: (userId: string) => go(`/user/${userId}`),
      openSource: (e: FeedEntry) => {
        if (e.label.kind === "group") go(`/group/${e.label.targetId}`);
        else if (e.label.kind === "family_space") go(`/space/${e.label.targetId}`);
      },
      openAbout: (userId: string) => go(`/user/${userId}/about`),
      openEdit: () => go("/edit-profile"),
      // A new post from the own profile (profile context); blocked while suspended (plan §5.2).
      openCompose: () => restriction.guard("post", () => go("/compose")),
      openProfile: (userId: string) => go(`/user/${userId}`),
      openSaved: () => go("/saved"),
      openPeople: (kind: FollowListKind) => go(`/people/${kind}`),
      openSettings: () => go("/settings"),
    };
  }, [router, restriction]);
}
