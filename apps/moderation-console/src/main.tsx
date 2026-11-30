import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { createSupabaseClient } from "@safeplace/api-client";
import { supabaseAdminApi, type AdminApi } from "./api/admin";
import { supabaseReviewApi, type ReviewApi } from "./api/review";
import { supabaseSessionApi, type ConsoleSessionApi } from "./api/session";
import { SessionProvider } from "./auth/SessionContext";
import { AdminProvider, type AdminPreset } from "./pages/admin/context";
import { ReviewProvider, type TaskPreset } from "./pages/review/context";
import { AppRoutes } from "./App";
import "./theme/tokens.css";
import "./theme/console.css";

interface Apis {
  session: ConsoleSessionApi;
  review: ReviewApi;
  admin: AdminApi;
  preset?: TaskPreset;
  adminPreset?: AdminPreset;
}

async function apis(): Promise<Apis> {
  // Dev-only lab states without a backend; the branch is dropped from production builds.
  const fixture = import.meta.env.DEV ? new URLSearchParams(location.search).get("fixture") : null;
  if (fixture) {
    const [f, r, a] = await Promise.all([import("./dev/fixtures"), import("./dev/reviewFixtures"), import("./dev/adminFixtures")]);
    return {
      session: f.fixtureApi(fixture),
      review: r.fixtureReviewApi(fixture),
      preset: r.fixturePreset(fixture),
      admin: a.fixtureAdminApi(fixture),
      adminPreset: a.fixtureAdminPreset(fixture),
    };
  }
  const env = import.meta.env;
  const supabase = createSupabaseClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);
  return {
    session: supabaseSessionApi(supabase),
    review: supabaseReviewApi(supabase, env.VITE_REVIEW_MEDIA_URL),
    admin: supabaseAdminApi(supabase),
  };
}

void apis().then(({ session, review, admin, preset, adminPreset }) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <SessionProvider api={session}>
          <ReviewProvider api={review} preset={preset}>
            <AdminProvider api={admin} preset={adminPreset}>
              <AppRoutes />
            </AdminProvider>
          </ReviewProvider>
        </SessionProvider>
      </BrowserRouter>
    </StrictMode>
  )
);
