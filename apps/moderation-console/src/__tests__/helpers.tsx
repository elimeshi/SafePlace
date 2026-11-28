import { configure, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { ReviewApi } from "../api/review";
import type { ConsoleMe, ConsoleSessionApi } from "../api/session";
import { SessionProvider } from "../auth/SessionContext";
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

export function renderAt(path: string, api: ConsoleSessionApi, ui: ReactNode, review: ReviewApi = fakeReview()) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SessionProvider api={api}>
        <ReviewProvider api={review}>{ui}</ReviewProvider>
      </SessionProvider>
    </MemoryRouter>
  );
}
