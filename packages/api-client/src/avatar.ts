import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvatarPreset, Gender, MediaClassification } from "@safeplace/visibility-policy";
import { LEVEL_COLUMNS, levelsFromRow, uploadMedia, type LevelColumns } from "./media";
import { resolveUploaderMediaViews, type UploaderMediaView } from "./moderation";
import { getMyProfile, updateOwnProfile } from "./profile";

/**
 * The avatar (Phase 5a plan §2 decisions 9–10, §6). A photo is user media like
 * any other (invariant #8): uploaded to the uploader's folder, then a
 * media_items row on the profile, whose insert trigger enqueues
 * classification. Until it resolves, others see the initial (fail closed); the
 * owner sees the photo with its state. Presets are app assets, not media.
 * Replacing or removing a photo deletes the previous row in the database
 * (orphan queue), unless moderation retains it.
 */

export async function setAvatarPhoto(
  supabase: SupabaseClient,
  userId: string,
  data: Blob | ArrayBuffer | Uint8Array,
  contentType: string
): Promise<{ mediaId: string }> {
  const { storagePath } = await uploadMedia(supabase, { uploaderId: userId, data, contentType });
  const { data: row, error } = await supabase
    .from("media_items")
    .insert({ profile_id: userId, uploader_id: userId, storage_path: storagePath, content_type: contentType })
    .select("id")
    .single();
  if (error || !row) throw new Error(`setAvatarPhoto: ${error?.message ?? "insert returned no row"}`);
  const mediaId = (row as { id: string }).id;
  try {
    await updateOwnProfile(supabase, "setAvatarPhoto", userId, { avatar_media_id: mediaId, avatar_preset: null });
  } catch (e) {
    // Not the avatar after all: drop the row so the orphan queue removes the bytes.
    await supabase.from("media_items").delete().eq("id", mediaId);
    throw e;
  }
  return { mediaId };
}

export const setAvatarPreset = (supabase: SupabaseClient, userId: string, preset: AvatarPreset) =>
  updateOwnProfile(supabase, "setAvatarPreset", userId, { avatar_preset: preset, avatar_media_id: null });

/** Back to the initial-letter avatar. */
export const removeAvatar = (supabase: SupabaseClient, userId: string) =>
  updateOwnProfile(supabase, "removeAvatar", userId, { avatar_preset: null, avatar_media_id: null });

/** The owner's own avatar photo and where it stands in the pipeline; null when the avatar is not a photo. */
export async function getMyAvatarState(supabase: SupabaseClient, gender: Gender): Promise<UploaderMediaView | null> {
  const me = await getMyProfile(supabase);
  if (!me?.avatarMediaId) return null;
  const { data, error } = await supabase
    .from("media_items_visible")
    .select(`id, classification, ${LEVEL_COLUMNS}`)
    .eq("id", me.avatarMediaId)
    .maybeSingle();
  if (error) throw new Error(`getMyAvatarState: ${error.message}`);
  if (!data) return null;
  const r = data as { id: string; classification: MediaClassification } & LevelColumns;
  return resolveUploaderMediaViews([{ id: r.id, classification: r.classification, levels: levelsFromRow(r) }], gender)[0] ?? null;
}
