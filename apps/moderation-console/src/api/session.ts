/**
 * The console's data access for sign-in and the staff session. Screens talk to
 * `ConsoleSessionApi` only; packages/db-testing console-client-contract.test.ts
 * runs the Supabase implementation below against the real SQL.
 */
import type { SupabaseClient } from "@safeplace/api-client";
import type { StaffRole } from "@safeplace/visibility-policy";

/** `console.me()` (plan §4.2). Callable at aal1 so the client knows where to send the user. */
export interface ConsoleMe {
  role: StaffRole | null;
  active: boolean;
  display_name?: string;
  aal: "aal1" | "aal2";
  /** An admin confirmed the media-area warning this session (fork 1). */
  review_entered: boolean;
}

export type AuthError = "invalid_credentials" | "invalid_code" | "invalid_link" | "weak_password" | "rate_limited" | "network";

/** `signed_out` ends the session at once; `changed` asks for a re-resolve (sign-in, refresh, MFA, user update). */
export type SessionEvent = "signed_out" | "changed";

export interface TotpEnrollment {
  factorId: string;
  secret: string;
  /** Supabase's QR as an SVG data URI; null renders the placeholder pattern. */
  qr: string | null;
}

export interface ConsoleSessionApi {
  hasSession(): Promise<boolean>;
  me(): Promise<ConsoleMe>;
  hasVerifiedTotp(): Promise<boolean>;
  signIn(email: string, password: string): Promise<AuthError | null>;
  /**
   * Takes the session an invite or recovery link brings (`#access_token=…`, or `?code=…`) from `href`.
   * Without tokens it keeps a stored session; with none at all, or an error in the URL: `invalid_link`.
   */
  linkSession(href: string): Promise<AuthError | null>;
  setPassword(password: string): Promise<AuthError | null>;
  enrollTotp(): Promise<TotpEnrollment>;
  /** Verifies a code against `factorId`, or against the verified TOTP factor when omitted. */
  verifyTotp(code: string, factorId?: string): Promise<AuthError | null>;
  signOut(): Promise<void>;
  /** Auth events from any source (this tab, another tab, token expiry). Returns the unsubscribe. */
  subscribe(cb: (event: SessionEvent) => void): () => void;
}

function authError(error: { name?: string; status?: number } | null, invalid: AuthError): AuthError | null {
  if (!error) return null;
  if (error.status === 429) return "rate_limited";
  return error.name === "AuthRetryableFetchError" || !error.status || error.status >= 500 ? "network" : invalid;
}

const CHANGED_EVENTS = new Set(["SIGNED_IN", "TOKEN_REFRESHED", "MFA_CHALLENGE_VERIFIED", "USER_UPDATED"]);

export function supabaseSessionApi(supabase: SupabaseClient): ConsoleSessionApi {
  const mfa = supabase.auth.mfa;
  const verifiedTotp = async () => {
    const { data, error } = await mfa.listFactors();
    if (error) throw error;
    return data.all.find((f) => f.factor_type === "totp" && f.status === "verified") ?? null;
  };

  return {
    async hasSession() {
      const { data } = await supabase.auth.getSession();
      return data.session !== null;
    },
    async me() {
      const { data, error } = await supabase.schema("console").rpc("me");
      if (error) throw error;
      return (Array.isArray(data) ? data[0] : data) as ConsoleMe;
    },
    async hasVerifiedTotp() {
      return (await verifiedTotp()) !== null;
    },
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return authError(error, "invalid_credentials");
    },
    async linkSession(href) {
      const url = new URL(href);
      const p = new URLSearchParams(url.hash.slice(1));
      url.searchParams.forEach((v, k) => p.has(k) || p.set(k, v));
      // An expired or used link comes back with error/error_code (Supabase's otp_expired).
      if (p.has("error") || p.has("error_code")) return "invalid_link";
      const code = p.get("code");
      const access_token = p.get("access_token");
      const refresh_token = p.get("refresh_token");
      // Read here, not by detectSessionInUrl, so only this page ever takes a session from a URL.
      const { error } = code
        ? await supabase.auth.exchangeCodeForSession(code)
        : access_token && refresh_token
          ? await supabase.auth.setSession({ access_token, refresh_token })
          : { error: null };
      if (error) return authError(error, "invalid_link");
      const { data } = await supabase.auth.getSession();
      return data.session ? null : "invalid_link";
    },
    async setPassword(password) {
      const { error } = await supabase.auth.updateUser({ password });
      return authError(error, error?.status === 422 ? "weak_password" : "invalid_link");
    },
    async enrollTotp() {
      // Drop abandoned enrolments (a reload mid-enrol) so they do not pile up on the account.
      const { data: list, error: listError } = await mfa.listFactors();
      if (listError) throw listError;
      for (const f of list.all) {
        if (f.factor_type === "totp" && f.status === "unverified") await mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await mfa.enroll({ factorType: "totp" });
      if (error) throw error;
      return { factorId: data.id, secret: data.totp.secret, qr: data.totp.qr_code };
    },
    async verifyTotp(code, factorId) {
      const id = factorId ?? (await verifiedTotp())?.id;
      if (!id) return "invalid_code";
      const { error } = await mfa.challengeAndVerify({ factorId: id, code });
      return authError(error, "invalid_code");
    },
    async signOut() {
      await supabase.auth.signOut();
    },
    subscribe(cb) {
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") cb("signed_out");
        // Deferred: calling supabase inside this callback can deadlock its auth lock.
        else if (CHANGED_EVENTS.has(event)) setTimeout(() => cb("changed"), 0);
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
