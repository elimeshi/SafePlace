import { configure, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { AdminApi } from "../api/admin";
import type { ReviewApi } from "../api/review";
import type { ConsoleMe, ConsoleSessionApi } from "../api/session";
import type { SettingsApi } from "../api/settings";
import { SessionProvider } from "../auth/SessionContext";
import { AdminProvider } from "../pages/admin/context";
import { SettingsProvider } from "../pages/admin/SettingsContext";
import { ReviewProvider } from "../pages/review/context";

// First renders resolve the session through several promises; 1 s (the default) is too tight on a loaded box (see vite.config testTimeout).
configure({ asyncUtilTimeout: 15_000 });

export const staff = (role: ConsoleMe["role"], over: Partial<ConsoleMe> = {}): ConsoleMe => ({
  role,
  active: true,
  display_name: "Test Staff",
  aal: "aal2",
  review_entered: false,
  ...over,
});

export function fakeApi(me: ConsoleMe | null, over: Partial<ConsoleSessionApi> = {}): ConsoleSessionApi {
  return {
    hasSession: async () => me !== null,
    me: async () => me!,
    hasVerifiedTotp: async () => true,
    signIn: async () => null,
    linkSession: async () => null,
    setPassword: async () => null,
    enrollTotp: async () => ({ factorId: "f1", secret: "ABCDEFGH", qr: null }),
    verifyTotp: async () => null,
    signOut: async () => {},
    subscribe: () => () => {},
    ...over,
  };
}

/** A review API that rejects every call; tests override what they use. */
export function fakeReview(over: Partial<ReviewApi> = {}): ReviewApi {
  const no = async (): Promise<never> => {
    throw new Error("fakeReview: not stubbed");
  };
  return {
    enter: no,
    list: async () => [],
    claim: no,
    release: no,
    get: no,
    mediaUrl: async () => "data:,",
    logReveal: no,
    decide: no,
    skip: no,
    history: async () => [],
    ...over,
  };
}

/** An admin API that rejects every call; tests override what they use. */
export function fakeAdmin(over: Partial<AdminApi> = {}): AdminApi {
  const no = async (): Promise<never> => {
    throw new Error("fakeAdmin: not stubbed");
  };
  return {
    list: async () => [],
    take: no,
    release: no,
    get: no,
    messageContext: no,
    revealReporter: no,
    decide: no,
    decideAppeal: no,
    user: no,
    searchUsers: async () => [],
    audit: async () => [],
    note: no,
    dashOps: no,
    dashReviewers: no,
    dashClassifier: no,
    classificationLog: no,
    ...over,
  };
}

/** A settings API that rejects every call; tests override what they use. */
export function fakeSettings(over: Partial<SettingsApi> = {}): SettingsApi {
  const no = async (): Promise<never> => {
    throw new Error("fakeSettings: not stubbed");
  };
  return { config: no, setConfig: no, pauses: async () => [], addPause: no, removePause: no, staff: no, setRole: no, deactivate: no, reactivate: no, invite: no, ...over };
}

export function renderAt(
  path: string,
  api: ConsoleSessionApi,
  ui: ReactNode,
  review: ReviewApi = fakeReview(),
  admin: AdminApi = fakeAdmin(),
  settings: SettingsApi = fakeSettings()
) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SessionProvider api={api}>
        <ReviewProvider api={review}>
          <AdminProvider api={admin}>
            <SettingsProvider api={settings}>{ui}</SettingsProvider>
          </AdminProvider>
        </ReviewProvider>
      </SessionProvider>
    </MemoryRouter>
  );
}
