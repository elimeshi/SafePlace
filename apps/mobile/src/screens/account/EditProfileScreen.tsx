import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Platform, View } from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import {
  appealClassification,
  getMyAvatarState,
  getMyProfile,
  getSignedMediaUrl,
  removeAvatar,
  setAvatarPhoto,
  setAvatarPreset,
  updateProfile,
  type MyProfile,
  type UploaderMediaView,
} from "@safeplace/api-client";
import { EmptyState, Skeleton } from "@safeplace/ui";
import { supabase } from "@/lib/supabase";
import { noticeDetailsText } from "@/lib/contentNotice";
import { useRestriction } from "@/screens/restriction/context";
import { accountCopy as copy } from "./copy";
import { AvatarGalleryView, AvatarSheet, EditProfileView } from "./EditProfileView";
import { avatarStatus, presetAt, presetIndexOf, profilePatch, shouldPollAvatar, validateProfileForm } from "./model";
import { ScreenFrame, useFocusLoad } from "./parts";

const POLL_MS = 2000;
/** ~5 minutes, as compose; afterwards the state shows on the next visit. */
const POLL_MAX = 150;

interface Loaded {
  profile: MyProfile;
  photoUrl: string | null;
  view: UploaderMediaView | null;
  /** Remount key: every focus starts from the saved profile, not a stale draft. */
  at: number;
}

async function loadAvatar(profile: MyProfile): Promise<Pick<Loaded, "photoUrl" | "view">> {
  if (!profile.avatarMediaId) return { photoUrl: null, view: null };
  const [signed, view] = await Promise.all([
    // The owner's own photo is served to them while it classifies (uploader short-circuit); removed media is not.
    getSignedMediaUrl(supabase, profile.avatarMediaId).catch(() => null),
    getMyAvatarState(supabase, profile.gender),
  ]);
  return { photoUrl: signed?.url ?? null, view };
}

async function load(): Promise<Loaded> {
  const profile = await getMyProfile(supabase);
  if (!profile) throw new Error("editProfile: no profile");
  return { profile, ...(await loadAvatar(profile)), at: Date.now() };
}

/** Edit profile (plan §7): name, bio, avatar photo (through the pipeline, invariant #8) or a preset. */
export function EditProfileScreen() {
  const [loaded, , retry] = useFocusLoad(load);
  if (loaded.status === "error") {
    return (
      <ScreenFrame>
        <EmptyState variant="error" {...errorProps} onAction={retry} />
      </ScreenFrame>
    );
  }
  if (loaded.status === "loading") {
    return (
      <ScreenFrame>
        <View style={{ alignItems: "center", gap: 16, padding: 18 }} testID="edit-loading">
          <Skeleton width={96} height={96} radius={48} />
          <Skeleton height={50} />
          <Skeleton height={112} />
        </View>
      </ScreenFrame>
    );
  }
  return <EditProfile key={loaded.data.at} initial={loaded.data} />;
}

const errorProps = { title: copy.edit.loadError.title, message: copy.edit.loadError.message, actionLabel: copy.edit.loadError.action };

function EditProfile({ initial }: { initial: Loaded }) {
  const router = useRouter();
  const { guard, guardFresh, handleWriteError } = useRestriction();
  const [profile, setProfile] = useState(initial.profile);
  const [form, setForm] = useState({ name: initial.profile.displayName, bio: initial.profile.bio ?? "" });
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl);
  const [view, setView] = useState(initial.view);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [error, setError] = useState<"save" | "avatar" | null>(null);
  const [saving, setSaving] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [gallery, setGallery] = useState<number | null | false>(false);
  const busy = useRef(false);

  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/settings/account")), [router]);

  // Poll the owner's own avatar until the pipeline has scored it (never waited on: the photo is already set).
  const pollFor = shouldPollAvatar(view) ? view?.id : undefined;
  useEffect(() => {
    if (!pollFor) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (n: number) => {
      try {
        const next = await getMyAvatarState(supabase, profile.gender);
        if (stop) return;
        if (next?.id === pollFor) setView(next);
        if (!shouldPollAvatar(next) || next?.id !== pollFor) return;
      } catch {
        if (stop) return;
      }
      if (n < POLL_MAX) timer = setTimeout(() => void tick(n + 1), POLL_MS);
    };
    timer = setTimeout(() => void tick(0), POLL_MS);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [pollFor, profile.gender]);

  // Android back closes the gallery before it leaves the screen.
  useEffect(() => {
    if (gallery === false) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setGallery(false);
      return true;
    });
    return () => sub.remove();
  }, [gallery]);

  /** Runs one avatar write; a suspended account gets the blocked sheet instead of the error bar. */
  const avatarWrite = useCallback(
    async (write: () => Promise<Partial<MyProfile>>, action: "profile_edit" | "media_upload") => {
      if (busy.current) return;
      busy.current = true;
      setError(null);
      try {
        const patch = await write();
        setProfile((p) => ({ ...p, ...patch }));
      } catch (e) {
        if (!(await handleWriteError(e, action))) setError("avatar");
      } finally {
        busy.current = false;
      }
    },
    [handleWriteError]
  );

  const clearPhoto = () => {
    setPhotoUrl(null);
    setView(null);
  };

  const upload = useCallback(async () => {
    if (busy.current) return;
    let asset: ImagePicker.ImagePickerAsset | undefined;
    try {
      // Images only: the pipeline classifies images (ADR 0010).
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85 });
      asset = r.canceled ? undefined : r.assets[0];
    } catch {
      setError("avatar");
      return;
    }
    if (!asset) return;
    const picked = asset;
    const before = { photoUrl, view };
    // The owner sees the photo at once, processing; others see the initial until it is classified.
    setPhotoUrl(picked.uri);
    setView({ id: "", classification: "unclassified", state: "processing", foundGroups: [] });
    await avatarWrite(async () => {
      try {
        const contentType = picked.mimeType ?? "image/jpeg";
        const data = await (await fetch(picked.uri)).arrayBuffer();
        // Inserts media_items { profile_id }: the insert trigger enqueues classification (invariant #8).
        const { mediaId } = await setAvatarPhoto(supabase, profile.id, data, contentType);
        setView({ id: mediaId, classification: "unclassified", state: "processing", foundGroups: [] });
        return { avatarMediaId: mediaId, avatarPreset: null };
      } catch (e) {
        setPhotoUrl(before.photoUrl);
        setView(before.view);
        throw e;
      }
    }, "media_upload");
  }, [avatarWrite, photoUrl, view, profile.id]);

  const remove = useCallback(
    () =>
      avatarWrite(async () => {
        await removeAvatar(supabase, profile.id);
        clearPhoto();
        return { avatarMediaId: null, avatarPreset: null };
      }, "profile_edit"),
    [avatarWrite, profile.id]
  );

  const applyPreset = useCallback(
    (i: number) => {
      const preset = presetAt(i);
      if (!preset) return;
      setGallery(false);
      void avatarWrite(async () => {
        await setAvatarPreset(supabase, profile.id, preset);
        clearPhoto();
        return { avatarMediaId: null, avatarPreset: preset };
      }, "profile_edit");
    },
    [avatarWrite, profile.id]
  );

  const save = useCallback(async () => {
    const patch = profilePatch(profile, form);
    if (!patch || !validateProfileForm(form).ok || saving) return;
    setSaving(true);
    setError(null);
    // Ask the server first: a suspension may have started since the app loaded (8a).
    if (await guardFresh("profile_edit")) return setSaving(false);
    try {
      await updateProfile(supabase, profile.id, patch);
      setSaving(false);
      leave();
    } catch (e) {
      setSaving(false);
      if (!(await handleWriteError(e, "profile_edit"))) setError("save");
    }
  }, [profile, form, saving, guardFresh, handleWriteError, leave]);

  const status = avatarStatus(view, dismissed);

  if (gallery !== false) {
    return (
      <ScreenFrame>
        <AvatarGalleryView
          name={profile.displayName}
          selected={gallery}
          onSelect={setGallery}
          onBack={() => setGallery(false)}
          onSave={() => gallery !== null && applyPreset(gallery)}
        />
      </ScreenFrame>
    );
  }

  return (
    <ScreenFrame
      onDismissSheet={() => setSheet(false)}
      sheet={
        sheet ? (
          <AvatarSheet
            hasAvatar={Boolean(profile.avatarMediaId || profile.avatarPreset)}
            onDismiss={() => setSheet(false)}
            onUpload={() => {
              setSheet(false);
              guard("media_upload", () => void upload());
            }}
            onGallery={() => {
              setSheet(false);
              guard("profile_edit", () => setGallery(presetIndexOf(profile.avatarPreset)));
            }}
            onRemove={() => {
              setSheet(false);
              guard("profile_edit", () => void remove());
            }}
          />
        ) : null
      }
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <EditProfileView
          displayName={profile.displayName}
          name={form.name}
          bio={form.bio}
          avatar={{ src: photoUrl ?? undefined, preset: presetIndexOf(profile.avatarPreset) }}
          status={status}
          noticeDetails={view ? noticeDetailsText(view.foundGroups) : undefined}
          canSave={!saving && validateProfileForm(form).ok && profilePatch(profile, form) !== null}
          error={error}
          onName={(name) => setForm((f) => ({ ...f, name }))}
          onBio={(bio) => setForm((f) => ({ ...f, bio }))}
          onBack={leave}
          onSave={() => void save()}
          onChangePhoto={() => setSheet(true)}
          onNoticeConfirm={() => setDismissed(view?.id ?? null)}
          onNoticeRemove={() => guard("profile_edit", () => void remove())}
          onNoticeAppeal={() => {
            const id = view?.id;
            if (!id) return;
            appealClassification(supabase, id)
              .then(() => setDismissed(id))
              .catch(() => setError("avatar"));
          }}
        />
      </KeyboardAvoidingView>
    </ScreenFrame>
  );
}
