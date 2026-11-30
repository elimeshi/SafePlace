/**
 * Dev-only fake session (`?fixture=<name>`, loaded only when import.meta.env.DEV)
 * to render lab states without a backend. Names follow the lab screens.
 * The names below are the lab's sample staff, not real people.
 */
import type { ConsoleMe, ConsoleSessionApi } from "../api/session";

const reviewer: ConsoleMe = { role: "reviewer", active: true, display_name: "רחל אדלר", aal: "aal2", review_entered: false };
const senior: ConsoleMe = { role: "senior_admin", active: true, display_name: "אלי מ.", aal: "aal2", review_entered: false };

const FIXTURES: Record<string, { session: boolean; me?: ConsoleMe; totp?: boolean; link?: "invalid_link" }> = {
  login: { session: false },
  mfa: { session: true, me: { ...reviewer, aal: "aal1" }, totp: true },
  mfaEnroll: { session: true, me: { ...reviewer, aal: "aal1" }, totp: false },
  // Not in the lab; open at /login/set-password: a new senior admin from the invite link, and an expired link.
  setPassword: { session: true, me: { ...senior, aal: "aal1" }, totp: false },
  inviteExpired: { session: false, link: "invalid_link" },
  deactivated: { session: true, me: { ...reviewer, active: false, aal: "aal1" } },
  reviewer: { session: true, me: reviewer },
  admin: { session: true, me: senior },
  adminInReview: { session: true, me: { ...senior, review_entered: true } },
  sessionError: { session: true },
  // Review-area lab screens use the reviewer session (the default) except these two.
  rAsAdmin: { session: true, me: { ...senior, review_entered: true } },
  aEnterReview: { session: true, me: senior },
  // Lab aCaseAppeal "permanent ban" kind: a plain admin meets the senior-only lock.
  aCaseAppealBan: { session: true, me: { ...senior, role: "admin", display_name: "שמואל טל" } },
  // Not a lab screen: the settings as a plain admin sees them (read-only).
  aSettingsRead: { session: true, me: { ...senior, role: "admin", display_name: "שמואל טל" } },
};

export function fixtureApi(name: string): ConsoleSessionApi {
  // Admin lab screens (a…) run as the lab's senior admin; review screens as the reviewer.
  const f = FIXTURES[name] ?? (/^a[A-Z]/.test(name) ? FIXTURES.admin! : FIXTURES.reviewer!);
  return {
    hasSession: async () => f.session,
    me: async () => {
      if (!f.me) throw new Error("fixture: network");
      return f.me;
    },
    hasVerifiedTotp: async () => f.totp ?? true,
    signIn: async () => "invalid_credentials",
    linkSession: async () => f.link ?? null,
    setPassword: async () => null,
    enrollTotp: async () => ({ factorId: "fixture", secret: "JBSWY3DPEHPK3PXP", qr: null }),
    verifyTotp: async () => "invalid_code",
    signOut: async () => {},
    subscribe: () => () => {},
  };
}
