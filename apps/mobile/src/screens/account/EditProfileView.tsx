import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  Avatar,
  BottomSheet,
  FlowTextInput,
  Icon,
  PresetAvatar,
  SheetRow,
  StateStrip,
  UploaderNotice,
  assistant,
  lh,
  rubik,
} from "@safeplace/ui";
import { theme } from "@/lib/theme";
import { accountCopy as copy } from "./copy";
import { BIO_MAX, NAME_MAX, charCount, type AvatarStatus } from "./model";
import { Body, TopBar } from "./parts";

const DANGER_TEXT = "#9B2C2C";
const AVATAR = 96;

export interface EditAvatar {
  src?: string;
  preset?: number | null;
  /** Dev fixtures: the lab's abstract scene instead of a photo. */
  slot?: ReactNode;
}

export interface EditProfileViewProps {
  /** The saved name: the avatar's initial. */
  displayName: string;
  name: string;
  bio: string;
  avatar: EditAvatar;
  status: AvatarStatus;
  /** The found groups, joined (the notice's "מה זוהה?"). */
  noticeDetails?: string;
  canSave: boolean;
  /** The inline error bar (lab `editError`), with the save or the avatar message. */
  error?: "save" | "avatar" | null;
  /** Fixtures: draw this field focused, as the lab does. */
  initialFocus?: "name" | "bio";
  onName: (s: string) => void;
  onBio: (s: string) => void;
  onBack?: () => void;
  onSave?: () => void;
  onChangePhoto?: () => void;
  onNoticeConfirm?: () => void;
  onNoticeRemove?: () => void;
  onNoticeAppeal?: () => void;
}

/** Lab `editScreen`: avatar with "שינוי תמונה", the avatar state, name and bio with counters. */
export function EditProfileView(p: EditProfileViewProps) {
  const [focus, setFocus] = useState<"name" | "bio" | null>(p.initialFocus ?? null);
  return (
    <>
      <TopBar title={copy.edit.title} onBack={p.onBack} action={{ label: copy.save, onPress: p.onSave, dim: !p.canSave }} />
      <Body white>
        <View style={{ alignItems: "center", gap: 10, paddingVertical: 18 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={copy.edit.changePhoto} onPress={p.onChangePhoto} testID="edit-avatar">
            <Avatar src={p.avatar.src} preset={p.avatar.preset} slot={p.avatar.slot} name={p.displayName} size={AVATAR} />
            <AvatarBadge status={p.status} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={p.onChangePhoto}>
            <Text style={{ ...rubik(15), color: theme.colors.primary }}>{copy.edit.changePhoto}</Text>
          </Pressable>
        </View>
        {p.status === "processing" || p.status === "review" ? (
          <View style={{ marginHorizontal: 18, marginBottom: 16, borderRadius: 12, overflow: "hidden" }}>
            <StateStrip
              kind={p.status === "processing" ? "processing" : "review"}
              message={p.status === "processing" ? copy.avatar.processing : copy.avatar.review}
            />
          </View>
        ) : null}
        {p.status === "notice" ? (
          <UploaderNotice
            mode="beforePublish"
            message={copy.avatar.notice}
            details={p.noticeDetails}
            backLabel={copy.avatar.remove}
            onConfirm={p.onNoticeConfirm}
            onBack={p.onNoticeRemove}
            onAppeal={p.onNoticeAppeal}
          />
        ) : null}
        {p.error ? (
          <View
            accessibilityRole="alert"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginHorizontal: 18,
              marginBottom: 14,
              paddingVertical: 10,
              paddingHorizontal: 12,
              borderRadius: 12,
              backgroundColor: theme.colors.dangerSoft,
            }}
            testID="edit-error"
          >
            <Icon name="alert-triangle" size={17} color={DANGER_TEXT} />
            <Text style={{ flex: 1, ...assistant(13.5), lineHeight: lh(13.5, 1.45), color: DANGER_TEXT }}>
              {p.error === "save" ? copy.edit.saveError : copy.edit.avatarError}
            </Text>
          </View>
        ) : null}
        <Field
          label={copy.edit.nameLabel}
          hint={copy.edit.nameHint}
          value={p.name}
          max={NAME_MAX}
          onChange={p.onName}
          focused={focus === "name"}
          onFocus={(on) => setFocus(on ? "name" : null)}
        />
        <Field
          label={copy.edit.bioLabel}
          hint={copy.edit.bioHint}
          value={p.bio}
          max={BIO_MAX}
          onChange={p.onBio}
          focused={focus === "bio"}
          onFocus={(on) => setFocus(on ? "bio" : null)}
          multiline
        />
      </Body>
    </>
  );
}

/** Lab `.avwrap .badge` (camera) or `.stt` (processing / review clock); none while the notice shows. */
function AvatarBadge({ status }: { status: AvatarStatus }) {
  if (status === "notice") return null;
  const tone =
    status === "processing"
      ? { size: 28, bg: theme.colors.cyan100, fg: theme.colors.cyan700, icon: "clock" as const }
      : status === "review"
        ? { size: 28, bg: theme.colors.warningSoft, fg: "#8A5A12", icon: "clock" as const }
        : { size: 30, bg: theme.colors.primary, fg: "#FFFFFF", icon: "camera" as const };
  return (
    <View
      style={{
        position: "absolute",
        bottom: 0,
        end: 0,
        width: tone.size,
        height: tone.size,
        borderRadius: tone.size / 2,
        backgroundColor: tone.bg,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: `0 0 0 3px ${theme.colors.surface}`,
      }}
    >
      <Icon name={tone.icon} size={15} color={tone.fg} />
    </View>
  );
}

/** Lab `.fld`: label, field (ringed while focused), hint and counter. */
function Field({
  label,
  hint,
  value,
  max,
  onChange,
  focused,
  onFocus,
  multiline = false,
}: {
  label: string;
  hint: string;
  value: string;
  max: number;
  onChange: (s: string) => void;
  focused: boolean;
  onFocus: (on: boolean) => void;
  multiline?: boolean;
}) {
  return (
    <View style={{ marginHorizontal: 18, marginBottom: 16, gap: 6 }}>
      <Text style={{ ...assistant(13, 700), color: theme.colors.ink500 }}>{label}</Text>
      <FlowTextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        maxLength={max}
        multiline={multiline}
        onFocus={() => onFocus(true)}
        onBlur={() => onFocus(false)}
        style={{
          borderWidth: 1.5,
          borderColor: focused ? theme.colors.primary : theme.colors.ink200,
          borderRadius: 14,
          backgroundColor: theme.colors.surface,
          paddingVertical: 12,
          paddingHorizontal: 14,
          ...assistant(16),
          lineHeight: lh(16, 1.5),
          color: theme.colors.ink900,
          textAlign: "right",
          textAlignVertical: "top",
          ...(multiline ? { minHeight: 112 } : null),
          ...(focused ? { boxShadow: "0 0 0 3px rgba(46,58,140,.14)" } : null),
        }}
      />
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
        <Text style={{ flexShrink: 1, ...assistant(12.5), lineHeight: lh(12.5, 1.4), color: theme.colors.ink400 }}>{hint}</Text>
        <Text style={{ ...assistant(12), color: theme.colors.ink400, fontVariant: ["tabular-nums"] }}>
          {charCount(value)}/{max}
        </Text>
      </View>
    </View>
  );
}

/** Lab `avatarSheet`: upload (through the content filter), gallery, remove. */
export function AvatarSheet({
  hasAvatar,
  onUpload,
  onGallery,
  onRemove,
  onDismiss,
}: {
  hasAvatar: boolean;
  onUpload?: () => void;
  onGallery?: () => void;
  onRemove?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <BottomSheet title={copy.avatar.sheetTitle} onDismiss={onDismiss} testID="avatar-sheet">
      <SheetRow icon="image" label={copy.avatar.upload} hint={copy.avatar.uploadHint} onPress={onUpload} testID="avatar-upload" />
      <SheetRow icon="palette" label={copy.avatar.gallery} onPress={onGallery} testID="avatar-gallery" />
      {hasAvatar ? (
        // SheetRow has no destructive tone; same metrics (Sheet.styles resolveSheetRowStyle) in the danger colour.
        <Pressable
          accessibilityRole="button"
          onPress={onRemove}
          style={{ flexDirection: "row", alignItems: "center", gap: 13, paddingVertical: 13, paddingHorizontal: 20 }}
          testID="avatar-remove"
        >
          <Icon name="trash" size={22} color={theme.colors.danger} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ ...assistant(15.5), color: theme.colors.danger }}>{copy.avatar.remove}</Text>
            <Text style={{ ...assistant(12.5), color: theme.colors.ink400 }}>{copy.avatar.removeHint}</Text>
          </View>
        </Pressable>
      ) : null}
    </BottomSheet>
  );
}

/** Lab `avatarGallery`: the 12 presets with the user's initial; "שמירה" applies the chosen one. */
export function AvatarGalleryView({
  name,
  selected,
  onSelect,
  onBack,
  onSave,
}: {
  name: string;
  selected: number | null;
  onSelect: (i: number) => void;
  onBack?: () => void;
  onSave?: () => void;
}) {
  return (
    <>
      <TopBar title={copy.avatar.galleryTitle} onBack={onBack} action={{ label: copy.save, onPress: onSave, dim: selected === null }} />
      <Body white>
        <Text style={{ paddingTop: 14, paddingHorizontal: 18, paddingBottom: 14, ...assistant(14.5), lineHeight: lh(14.5, 1.55), color: theme.colors.ink500 }}>
          {copy.avatar.galleryIntro}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 14, padding: 18 }}>
          {Array.from({ length: 12 }, (_, i) => (
            <Pressable
              key={i}
              accessibilityRole="radio"
              accessibilityLabel={copy.avatar.presetA11y(i + 1)}
              accessibilityState={{ checked: i === selected }}
              onPress={() => onSelect(i)}
              style={{ width: 78, alignItems: "center", padding: 4 }}
              testID={`preset-${i}`}
            >
              <PresetAvatar index={i} name={name} size={66} selected={i === selected} />
            </Pressable>
          ))}
        </View>
      </Body>
    </>
  );
}
