import type { ReactElement, ReactNode } from "react";
import { View } from "react-native";
import type { BlockedUser } from "@safeplace/api-client";
import { PeopleRow, SettingsGroup, SettingsRow } from "@safeplace/ui";
import { accountCopy as copy } from "@/screens/account/copy";
import { AvatarGalleryView, AvatarSheet, EditProfileView, type EditProfileViewProps } from "@/screens/account/EditProfileView";
import { dayMonth, presetIndexOf } from "@/screens/account/model";
import { Body, TopBar } from "@/screens/account/parts";
import {
  AccountSettingsView,
  BlockedListView,
  PrivacySettingsView,
  SettingsRootView,
  SignOutSheet,
  UnblockSheet,
} from "@/screens/account/SettingsViews";
import { BlockedSheet } from "@/screens/restriction/BlockedSheet";
import { RESTRICTION_FIXTURES } from "@/screens/restriction/fixtures";
import { Phone, SceneArt, StatusBarMock } from "./fixtures";

/**
 * Phase 5a edit-profile / avatar / settings / privacy / block-list screens of
 * docs/design/phase-5a-personal/personal-lab.html, built from the real views
 * with the lab's data (`/gallery?screen=<name>`, cases-5a-account.json).
 */

const noop = () => {};
const ME = { name: "אבי מזרחי", bio: "מתנדב בגמ״ח הספרים של השכונה. כותב פה על מה שקורה אצלנו ברמות." };

const Shell = ({ name, children, overlay }: { name: string; children: ReactNode; overlay?: ReactNode }) => (
  <Phone name={name} bare>
    <StatusBarMock />
    {children}
    {overlay}
  </Phone>
);

const Edit = (o: Partial<EditProfileViewProps> = {}) => (
  <EditProfileView
    displayName={ME.name}
    name={ME.name}
    bio={ME.bio}
    avatar={{ slot: <SceneArt k="hills" /> }}
    status="none"
    canSave
    initialFocus="bio"
    onName={noop}
    onBio={noop}
    {...o}
  />
);

const at = (d: number, m: number) => new Date(2026, m - 1, d, 12).toISOString();
const BLOCKED: BlockedUser[] = [
  { userId: "b1", displayName: "יהודה שטרן", avatarPreset: null, blockedAt: at(18, 11) },
  { userId: "b2", displayName: "אהרן קליין", avatarPreset: "p10", blockedAt: at(2, 11) },
  { userId: "b3", displayName: "ברוך וייס", avatarPreset: null, blockedAt: at(21, 10) },
];

/** The lab draws unblockConfirm's list without the note. */
const BlockedRows = () => (
  <>
    {BLOCKED.map((u, i) => (
      <PeopleRow
        key={u.userId}
        name={u.displayName}
        subtitle={copy.blocked.since(dayMonth(u.blockedAt))}
        avatarPreset={presetIndexOf(u.avatarPreset)}
        avatarSize={44}
        actionLabel={copy.blocked.unblock}
        divider={i > 0}
      />
    ))}
  </>
);

const s = copy.settings;

export const ACCOUNT_SCENES: Record<string, () => ReactElement> = {
  editProfile: () => <Shell name="editProfile">{Edit()}</Shell>,
  avatarSheet: () => <Shell name="avatarSheet" overlay={<AvatarSheet hasAvatar />}>{Edit()}</Shell>,
  avatarGallery: () => (
    <Shell name="avatarGallery">
      <AvatarGalleryView name={ME.name} selected={6} onSelect={noop} />
    </Shell>
  ),
  avatarProcessing: () => <Shell name="avatarProcessing">{Edit({ status: "processing" })}</Shell>,
  avatarReview: () => <Shell name="avatarReview">{Edit({ status: "review" })}</Shell>,
  avatarNotice: () => <Shell name="avatarNotice">{Edit({ status: "notice", noticeDetails: "נשים" })}</Shell>,
  editSuspended: () => (
    <Shell name="editSuspended" overlay={<BlockedSheet restriction={RESTRICTION_FIXTURES.mBlockedSheet!.restriction} onClose={noop} />}>
      {Edit()}
    </Shell>
  ),
  editError: () => <Shell name="editError">{Edit({ error: "save" })}</Shell>,

  settings: () => (
    <Shell name="settings">
      <SettingsRootView />
    </Shell>
  ),
  settingsAccount: () => (
    <Shell name="settingsAccount">
      <AccountSettingsView name={ME.name} />
    </Shell>
  ),
  settingsPrivacy: () => (
    <Shell name="settingsPrivacy">
      <PrivacySettingsView values={{ exposure: "public", follow: "everyone", discover: "everyone" }} blockedCount={3} />
    </Shell>
  ),
  blockedList: () => (
    <Shell name="blockedList">
      <BlockedListView users={BLOCKED} />
    </Shell>
  ),
  blockedEmpty: () => (
    <Shell name="blockedEmpty">
      <BlockedListView users={[]} />
    </Shell>
  ),
  unblockConfirm: () => (
    <Shell name="unblockConfirm" overlay={<UnblockSheet name={BLOCKED[0]!.displayName} />}>
      <TopBar title={copy.blocked.title} />
      <Body>
        <BlockedRows />
      </Body>
    </Shell>
  ),
  signOut: () => (
    <Shell name="signOut" overlay={<SignOutSheet />}>
      <TopBar title={s.title} />
      <Body>
        <View style={{ paddingTop: 14 }}>
          <SettingsGroup>
            <SettingsRow icon="user" title={s.account} />
            <SettingsRow icon="lock" title={s.privacy} />
            <SettingsRow icon="shield-check" title={s.filter} />
          </SettingsGroup>
        </View>
      </Body>
    </Shell>
  ),
};
