import { useCallback, useState } from "react";
import { useRouter, type Href } from "expo-router";
import {
  getMyBlockedUsers,
  getMyProfile,
  signOut,
  unblockUser,
  updatePrivacy,
  type BlockedUser,
} from "@safeplace/api-client";
import { EmptyState, Skeleton, Toast } from "@safeplace/ui";
import { View } from "react-native";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/session/SessionProvider";
import { accountCopy as copy } from "./copy";
import { ScreenFrame, TopBar, useFocusLoad, type Loaded } from "./parts";
import {
  AccountSettingsView,
  BlockedListView,
  PrivacySettingsView,
  SettingsRootView,
  SignOutSheet,
  UnblockSheet,
  type PrivacyValues,
} from "./SettingsViews";

/** One page of the block list. shortcut: the first 100 only (the RPC's cap); add paging when lists grow past it. */
const BLOCK_PAGE = 100;

function useBack(fallback: Href) {
  const router = useRouter();
  return useCallback(() => (router.canGoBack() ? router.back() : router.replace(fallback)), [router, fallback]);
}

function Pending({ state, title, onBack, onRetry, errorCopy }: {
  state: Loaded<unknown>;
  title: string;
  onBack: () => void;
  onRetry: () => void;
  errorCopy: { title: string; message: string; action: string };
}) {
  return (
    <ScreenFrame>
      <TopBar title={title} onBack={onBack} />
      {state.status === "error" ? (
        <EmptyState variant="error" title={errorCopy.title} message={errorCopy.message} actionLabel={errorCopy.action} onAction={onRetry} />
      ) : (
        <View style={{ paddingTop: 14, gap: 1 }} testID="settings-loading">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} height={54} radius={0} />
          ))}
        </View>
      )}
    </ScreenFrame>
  );
}

function ErrorToast({ message, onHide }: { message: string | null; onHide: () => void }) {
  return message ? <Toast message={message} icon="alert-triangle" bottom={24} durationMs={3000} onHide={onHide} /> : null;
}

export function SettingsRootScreen() {
  const router = useRouter();
  const back = useBack("/profile");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const doSignOut = async () => {
    setBusy(true);
    const { error } = await signOut(supabase);
    setBusy(false);
    setConfirm(false);
    if (error) return setToast(copy.signOut.error);
    // The (app) gate would redirect anyway once the session is gone; go there directly.
    router.replace("/welcome");
  };
  return (
    <ScreenFrame
      onDismissSheet={() => setConfirm(false)}
      sheet={confirm ? <SignOutSheet busy={busy} onConfirm={() => void doSignOut()} onCancel={() => setConfirm(false)} /> : null}
    >
      <SettingsRootView
        onBack={back}
        // filter / feed are built in another slice of Phase 5a; only the routes are named here.
        onOpen={(page) => router.push(`/settings/${page}` as Href)}
        onSignOut={() => setConfirm(true)}
      />
      <ErrorToast message={toast} onHide={() => setToast(null)} />
    </ScreenFrame>
  );
}

const loadMyProfile = async () => {
  const p = await getMyProfile(supabase);
  if (!p) throw new Error("settings: no profile");
  return p;
};

export function AccountSettingsScreen() {
  const router = useRouter();
  const back = useBack("/settings");
  const [state, , retry] = useFocusLoad(loadMyProfile);
  if (state.status !== "ready") {
    return <Pending state={state} title={copy.account.title} onBack={back} onRetry={retry} errorCopy={copy.edit.loadError} />;
  }
  return (
    <ScreenFrame>
      <AccountSettingsView name={state.data.displayName} onBack={back} onEditProfile={() => router.push("/edit-profile")} />
    </ScreenFrame>
  );
}

async function loadPrivacy() {
  const [p, blocked] = await Promise.all([loadMyProfile(), getMyBlockedUsers(supabase, null, BLOCK_PAGE)]);
  const values: PrivacyValues = { exposure: p.defaultPostExposure, follow: p.whoCanFollow, discover: p.discoverableInSearch };
  return { userId: p.id, values, blockedCount: blocked.nextCursor ? `${blocked.items.length}+` : blocked.items.length };
}

export function PrivacySettingsScreen() {
  const router = useRouter();
  const back = useBack("/settings");
  const [state, set, retry] = useFocusLoad(loadPrivacy);
  const [toast, setToast] = useState<string | null>(null);
  if (state.status !== "ready") {
    return <Pending state={state} title={copy.privacy.title} onBack={back} onRetry={retry} errorCopy={copy.edit.loadError} />;
  }
  const data = state.data;
  // One tap writes (not a dangerous setting, plan §2): show it at once, put it back if the write fails.
  const change = (patch: Partial<PrivacyValues>) => {
    set({ ...data, values: { ...data.values, ...patch } });
    updatePrivacy(supabase, data.userId, {
      defaultPostExposure: patch.exposure,
      whoCanFollow: patch.follow,
      discoverableInSearch: patch.discover,
    }).catch(() => {
      set(data);
      setToast(copy.privacy.saveError);
    });
  };
  return (
    <ScreenFrame>
      <PrivacySettingsView
        values={data.values}
        blockedCount={data.blockedCount}
        onBack={back}
        onChange={change}
        onBlocked={() => router.push("/settings/blocked")}
      />
      <ErrorToast message={toast} onHide={() => setToast(null)} />
    </ScreenFrame>
  );
}

const loadBlocked = async () => (await getMyBlockedUsers(supabase, null, BLOCK_PAGE)).items;

export function BlockedListScreen() {
  const back = useBack("/settings/privacy");
  const { user } = useSession();
  const [state, set, retry] = useFocusLoad(loadBlocked);
  const [target, setTarget] = useState<BlockedUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  if (state.status !== "ready") {
    return <Pending state={state} title={copy.blocked.title} onBack={back} onRetry={retry} errorCopy={copy.blocked.loadError} />;
  }
  const users = state.data;
  const unblock = async (u: BlockedUser) => {
    if (!user) return;
    setBusy(true);
    try {
      await unblockUser(supabase, user.id, u.userId);
      // The list updates in place; follows are not restored (decision 13).
      set(users.filter((x) => x.userId !== u.userId));
    } catch {
      setToast(copy.blocked.unblockError);
    } finally {
      setBusy(false);
      setTarget(null);
    }
  };
  return (
    <ScreenFrame
      onDismissSheet={() => setTarget(null)}
      sheet={target ? <UnblockSheet name={target.displayName} busy={busy} onConfirm={() => void unblock(target)} onCancel={() => setTarget(null)} /> : null}
    >
      <BlockedListView users={users} onBack={back} onUnblock={setTarget} />
      <ErrorToast message={toast} onHide={() => setToast(null)} />
    </ScreenFrame>
  );
}
