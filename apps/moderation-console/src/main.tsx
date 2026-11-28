import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { createSupabaseClient } from "@safeplace/api-client";
import { supabaseReviewApi, type ReviewApi } from "./api/review";
import { supabaseSessionApi, type ConsoleSessionApi } from "./api/session";
import { SessionProvider } from "./auth/SessionContext";
import { ReviewProvider, type TaskPreset } from "./pages/review/context";
import { AppRoutes } from "./App";
import "./theme/tokens.css";
import "./theme/console.css";

async function apis(): Promise<{ session: ConsoleSessionApi; review: ReviewApi; preset?: TaskPreset }> {
  // Dev-only lab states without a backend; the branch is dropped from production builds.
  const fixture = import.meta.env.DEV ? new URLSearchParams(location.search).get("fixture") : null;
  if (fixture) {
    const [f, r] = await Promise.all([import("./dev/fixtures"), import("./dev/reviewFixtures")]);
    return { session: f.fixtureApi(fixture), review: r.fixtureReviewApi(fixture), preset: r.fixturePreset(fixture) };
  }
  const env = import.meta.env;
  const supabase = createSupabaseClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);
  return { session: supabaseSessionApi(supabase), review: supabaseReviewApi(supabase, env.VITE_REVIEW_MEDIA_URL) };
}

void apis().then(({ session, review, preset }) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <SessionProvider api={session}>
          <ReviewProvider api={review} preset={preset}>
            <AppRoutes />
          </ReviewProvider>
        </SessionProvider>
      </BrowserRouter>
    </StrictMode>
  )
);
