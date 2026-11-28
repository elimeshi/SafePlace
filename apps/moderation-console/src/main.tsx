import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { createSupabaseClient } from "@safeplace/api-client";
import { supabaseSessionApi, type ConsoleSessionApi } from "./api/session";
import { SessionProvider } from "./auth/SessionContext";
import { AppRoutes } from "./App";
import "./theme/tokens.css";
import "./theme/console.css";

async function sessionApi(): Promise<ConsoleSessionApi> {
  // Dev-only lab states without a backend; the branch is dropped from production builds.
  const fixture = import.meta.env.DEV ? new URLSearchParams(location.search).get("fixture") : null;
  if (fixture) return (await import("./dev/fixtures")).fixtureApi(fixture);
  const env = import.meta.env;
  return supabaseSessionApi(createSupabaseClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY));
}

void sessionApi().then((api) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <SessionProvider api={api}>
          <AppRoutes />
        </SessionProvider>
      </BrowserRouter>
    </StrictMode>
  )
);
