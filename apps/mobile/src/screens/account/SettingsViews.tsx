import { View } from "react-native";
import type { BlockedUser, ExposureKind } from "@safeplace/api-client";
import type { DiscoverableInSearch, WhoCanFollow } from "@safeplace/visibility-policy";
import { ConfirmSheet, EmptyState, NoteBanner, PeopleRow, SettingsGroup, SettingsRow } from "@safeplace/ui";
import { accountCopy as copy } from "./copy";
import { dayMonth, presetIndexOf } from "./model";
import { Body, TopBar } from "./parts";

const c = copy.settings;

/** Lab `settings`: six categories in spec order (two "בקרוב"), sign out at the bottom (decision 3). */
export function SettingsRootView({
  onBack,
  onOpen,
  onSignOut,
}: {
  onBack?: () => void;
  onOpen?: (page: "account" | "privacy" | "filter" | "feed") => void;
  onSignOut?: () => void;
}) {
  return (
    <>
      <TopBar title={c.title} onBack={onBack} />
      <Body>
        <View style={{ paddingTop: 14 }}>
          <SettingsGroup>
            <SettingsRow icon="user" title={c.account} hint={c.accountHint} onPress={() => onOpen?.("account")} testID="settings-account" />
            <SettingsRow icon="lock" title={c.privacy} hint={c.privacyHint} onPress={() => onOpen?.("privacy")} testID="settings-privacy" />
            <SettingsRow icon="shield-check" title={c.filter} hint={c.filterHint} onPress={() => onOpen?.("filter")} testID="settings-filter" />
            <SettingsRow icon="bell" title={c.notifications} soon />
            <SettingsRow icon="sliders" title={c.feed} onPress={() => onOpen?.("feed")} testID="settings-feed" />
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow icon="alert-triangle" title={c.danger} soon danger />
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow icon="log-out" title={c.signOut} trailing="none" onPress={onSignOut} testID="settings-sign-out" />
          </SettingsGroup>
        </View>
      </Body>
    </>
  );
}

/** Lab `signOut` (drawn over a shortened root; the sheet is what matters). */
export function SignOutSheet({ onConfirm, onCancel, busy = false }: { onConfirm?: () => void; onCancel?: () => void; busy?: boolean }) {
  return (
    <ConfirmSheet
      title={copy.signOut.title}
      body={copy.signOut.body}
      actions={[
        { label: copy.signOut.confirm, onPress: onConfirm, disabled: busy, testID: "sign-out-confirm" },
        { label: copy.signOut.cancel, variant: "secondary", onPress: onCancel },
      ]}
      onDismiss={onCancel}
      testID="sign-out-sheet"
    />
  );
}

/** Lab `settingsAccount` (06 §3.1): name / photo / bio live; email, password, gender are Phase 6. */
export function AccountSettingsView({ name, onBack, onEditProfile }: { name: string; onBack?: () => void; onEditProfile?: () => void }) {
  const a = copy.account;
  return (
    <>
      <TopBar title={a.title} onBack={onBack} />
      <Body>
        <View style={{ paddingTop: 14 }}>
          <SettingsGroup>
            <SettingsRow icon="pencil" title={a.profile} hint={name} onPress={onEditProfile} testID="account-edit-profile" />
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow icon="mail" title={a.email} soon />
            <SettingsRow icon="key" title={a.password} soon />
            <SettingsRow icon="user" title={a.gender} soon />
          </SettingsGroup>
        </View>
      </Body>
    </>
  );
}

export interface PrivacyValues {
  exposure: ExposureKind;
  follow: WhoCanFollow;
  discover: DiscoverableInSearch;
}

/**
 * Lab `settingsPrivacy` (06 §3.2, decisions 7–8). Not a dangerous setting: one
 * tap writes it. "קבוצות בלבד" waits for 5b, "רק באישור" for Phase 7.
 */
export function PrivacySettingsView({
  values,
  blockedCount,
  onBack,
  onChange,
  onBlocked,
}: {
  values: PrivacyValues;
  /** Shown before the chevron; omitted while unknown. */
  blockedCount?: string | number;
  onBack?: () => void;
  onChange?: (patch: Partial<PrivacyValues>) => void;
  onBlocked?: () => void;
}) {
  const p = copy.privacy;
  const radio = <K extends keyof PrivacyValues>(key: K, value: PrivacyValues[K], title: string) => (
    <SettingsRow
      key={value}
      title={title}
      trailing={{ radio: values[key] === value }}
      onPress={values[key] === value ? undefined : () => onChange?.({ [key]: value } as Partial<PrivacyValues>)}
      testID={`privacy-${key}-${value}`}
    />
  );
  return (
    <>
      <TopBar title={p.title} onBack={onBack} />
      <Body>
        <View style={{ paddingTop: 8 }}>
          <SettingsGroup title={p.exposure}>
            {radio("exposure", "public", p.exposurePublic)}
            {radio("exposure", "followers_only", p.exposureFollowers)}
            <SettingsRow title={p.exposureGroups} soon />
            <SettingsRow hint={p.exposureHint} trailing="none" />
          </SettingsGroup>
          <SettingsGroup title={p.follow}>
            {radio("follow", "everyone", p.followEveryone)}
            <SettingsRow title={p.followApproval} soon />
          </SettingsGroup>
          <SettingsGroup title={p.discover}>
            {radio("discover", "everyone", p.discoverEveryone)}
            {radio("discover", "followers_only", p.discoverFollowers)}
            {radio("discover", "nobody", p.discoverNobody)}
            <SettingsRow hint={p.discoverHint} trailing="none" />
          </SettingsGroup>
          <SettingsGroup>
            <SettingsRow icon="ban" title={p.blocked} value={blockedCount} onPress={onBlocked} testID="privacy-blocked" />
            <SettingsRow icon="activity" title={p.activity} soon />
          </SettingsGroup>
        </View>
      </Body>
    </>
  );
}

/** Lab `blockedList` / `blockedEmpty` (07 §7.4): names and initial or preset only, never a photo. */
export function BlockedListView({
  users,
  onBack,
  onUnblock,
}: {
  users: readonly BlockedUser[];
  onBack?: () => void;
  onUnblock?: (u: BlockedUser) => void;
}) {
  const b = copy.blocked;
  return (
    <>
      <TopBar title={b.title} onBack={onBack} />
      {users.length === 0 ? (
        <Body white>
          <EmptyState variant="empty" icon="ban" title={b.emptyTitle} message={b.emptyMessage} actionLabel="" paddingTop={110} />
        </Body>
      ) : (
        <Body>
          <NoteBanner text={b.note} />
          {users.map((u, i) => (
            <PeopleRow
              key={u.userId}
              name={u.displayName}
              subtitle={b.since(dayMonth(u.blockedAt))}
              avatarPreset={presetIndexOf(u.avatarPreset)}
              avatarSize={44}
              actionLabel={b.unblock}
              onAction={() => onUnblock?.(u)}
              divider={i > 0}
              testID={`blocked-${u.userId}`}
            />
          ))}
        </Body>
      )}
    </>
  );
}

/** Lab `unblockConfirm`: a short confirm, no typed step (plan §2). */
export function UnblockSheet({ name, onConfirm, onCancel, busy = false }: { name: string; onConfirm?: () => void; onCancel?: () => void; busy?: boolean }) {
  const b = copy.blocked;
  return (
    <ConfirmSheet
      title={b.confirmTitle(name)}
      body={b.confirmBody}
      actions={[
        { label: b.unblock, onPress: onConfirm, disabled: busy, testID: "unblock-confirm" },
        { label: b.keep, variant: "secondary", onPress: onCancel },
      ]}
      onDismiss={onCancel}
      testID="unblock-sheet"
    />
  );
}
