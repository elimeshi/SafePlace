import type { UploaderMediaView } from "@safeplace/api-client";
import { AVATAR_PRESETS, type AvatarPreset } from "@safeplace/visibility-policy";

/**
 * Pure rules of the edit-profile screen. Limits mirror the database checks
 * (plan §4.1: char_length(display_name) between 2 and 30, char_length(bio) <= 300),
 * which count code points, so these do too.
 */
export const NAME_MIN = 2;
export const NAME_MAX = 30;
export const BIO_MAX = 300;

export const charCount = (s: string) => [...s].length;

export interface ProfileForm {
  name: string;
  bio: string;
}

export function validateProfileForm(f: ProfileForm): { nameOk: boolean; bioOk: boolean; ok: boolean } {
  const n = charCount(f.name.trim());
  const nameOk = n >= NAME_MIN && n <= NAME_MAX;
  const bioOk = charCount(f.bio.trim()) <= BIO_MAX;
  return { nameOk, bioOk, ok: nameOk && bioOk };
}

/** The changed fields, trimmed (an empty bio is stored as null); null when nothing changed. */
export function profilePatch(
  saved: { displayName: string; bio: string | null },
  f: ProfileForm
): { displayName?: string; bio?: string | null } | null {
  const name = f.name.trim();
  const bio = f.bio.trim() || null;
  const patch: { displayName?: string; bio?: string | null } = {};
  if (name !== saved.displayName) patch.displayName = name;
  if (bio !== (saved.bio?.trim() || null)) patch.bio = bio;
  return Object.keys(patch).length ? patch : null;
}

/**
 * What the owner is told about their avatar photo (plan decision 10). The state
 * itself comes from visibility-policy (resolveUploaderMediaState via
 * getMyAvatarState); this only maps it to the screen. "removed" and "published"
 * say nothing: a removed photo is withheld from its owner too and renders as the initial.
 */
export type AvatarStatus = "none" | "processing" | "review" | "notice";

export function avatarStatus(view: UploaderMediaView | null, dismissedNoticeFor: string | null): AvatarStatus {
  switch (view?.state) {
    case "processing":
      return "processing";
    case "under_review":
      return "review";
    case "filtered_for_some_viewers":
      return view.id === dismissedNoticeFor ? "none" : "notice";
    default:
      return "none";
  }
}

/** Keep asking while the pipeline has not scored the photo (as compose does for post media). */
export const shouldPollAvatar = (view: UploaderMediaView | null) => view?.state === "processing";

/** profiles.avatar_preset ('p01'…'p12') ↔ the ui's 0-based preset index. */
export function presetIndexOf(p: AvatarPreset | null | undefined): number | null {
  const i = p ? AVATAR_PRESETS.indexOf(p) : -1;
  return i >= 0 ? i : null;
}
export const presetAt = (i: number): AvatarPreset | undefined => AVATAR_PRESETS[i];

/** "18.11" for the block list's "נחסם ב-…" (device time zone). */
export function dayMonth(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
}
