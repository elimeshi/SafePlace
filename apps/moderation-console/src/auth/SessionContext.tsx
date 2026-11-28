import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ConsoleSessionApi } from "../api/session";
import { resolveSession, type SessionState } from "./state";

export type SessionNotice = "not_staff" | null;

interface SessionValue {
  api: ConsoleSessionApi;
  /** null while the first resolve runs. */
  state: SessionState | null;
  notice: SessionNotice;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ api, children }: { api: ConsoleSessionApi; children: ReactNode }) {
  const [state, setState] = useState<SessionState | null>(null);
  const [notice, setNotice] = useState<SessionNotice>(null);
  // Monotonic: only the latest refresh (or a sign-out event after it) may set the state.
  const seq = useRef(0);

  const toLogin = useCallback(() => {
    seq.current += 1;
    setState({ step: "login" });
  }, []);

  const refresh = useCallback(async () => {
    const id = ++seq.current;
    let next: SessionState;
    try {
      next = await resolveSession(api);
    } catch {
      next = { step: "error" };
    }
    if (id !== seq.current) return;
    if (next.step === "not_staff") {
      // App accounts never get a console session (fork 5). The SIGNED_OUT event lands on login too.
      setNotice("not_staff");
      toLogin();
      await api.signOut().catch(() => {});
      return;
    }
    if (next.step !== "login") setNotice(null);
    setState(next);
  }, [api, toLogin]);

  const signOut = useCallback(async () => {
    await api.signOut().catch(() => {});
    await refresh();
  }, [api, refresh]);

  useEffect(() => {
    void refresh();
    const unsubscribe = api.subscribe((event) => (event === "signed_out" ? toLogin() : void refresh()));
    // Deactivation, role changes and sign-outs elsewhere show up when the staff member comes back.
    const onFocus = () => void refresh();
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [api, refresh, toLogin]);

  return <Ctx.Provider value={{ api, state, notice, refresh, signOut }}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}
