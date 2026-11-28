import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { ConsoleMe, ConsoleSessionApi } from "../api/session";
import { SessionProvider } from "../auth/SessionContext";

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

export function renderAt(path: string, api: ConsoleSessionApi, ui: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SessionProvider api={api}>{ui}</SessionProvider>
    </MemoryRouter>
  );
}
