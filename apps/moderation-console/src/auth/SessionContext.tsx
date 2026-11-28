import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { ConsoleSessionApi } from "../api/session";
import { resolveSession, type SessionState } from "./state";

export type SessionNotice = "not_staff" | "network" | null;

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

  const refresh = useCallback(async () => {
    try {
      const next = await resolveSession(api);
      if (next.step === "not_staff") {
        // App accounts never get a console session (fork 5).
        await api.signOut();
        setNotice("not_staff");
        setState({ step: "login" });
        return;
      }
      setNotice(null);
      setState(next);
    } catch {
      setNotice("network");
      setState({ step: "login" });
    }
  }, [api]);

  const signOut = useCallback(async () => {
    await api.signOut();
    await refresh();
  }, [api, refresh]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return <Ctx.Provider value={{ api, state, notice, refresh, signOut }}>{children}</Ctx.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}
