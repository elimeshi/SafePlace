import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useSession } from "./auth/SessionContext";
import { AUTH_PATH, areaAccess, homePath, type Area } from "./auth/state";
import type { NavKey } from "./components/Shell";
import { shellCopy } from "./copy/shell";
import { reviewCopy } from "./copy/review";
import { AuthRoute, SessionError } from "./pages/Auth";
import { NoAccess, Placeholder } from "./pages/Placeholder";

/** Every area route needs an active staff session at aal2 (plan §5.1, fork 5). */
function RequireStaff() {
  const { state } = useSession();
  const { pathname, search } = useLocation();
  if (!state) return null;
  if (state.step === "error") return <SessionError />;
  // `from`: AuthRoute returns here after sign-in when the role may open it.
  if (state.step !== "ready") return <Navigate to={AUTH_PATH[state.step]} replace state={{ from: pathname + search }} />;
  return <Outlet />;
}

/** Role guard: a reviewer on /admin/* gets "no access"; an admin enters /review only after the warning. */
function AreaGuard({ area }: { area: Area }) {
  const me = useSession().state?.me;
  if (!me) return null;
  const access = areaAccess(me, area);
  if (access === "no_access") return <NoAccess />;
  if (access === "enter_review") return <Navigate to="/admin/enter-review" replace />;
  return <Outlet />;
}

function Home() {
  const me = useSession().state?.me;
  return me ? <Navigate to={homePath(me)} replace /> : null;
}

// Placeholders until Task 13 (review), Task 14 (admin 8a) and milestone 8b fill them.
const REVIEW_PAGES: ReadonlyArray<readonly [string, NavKey, string]> = [
  ["task/:id", "tasks", reviewCopy.queueTitle],
  ["history", "history", reviewCopy.historyTitle],
  ["rubric", "rubric", shellCopy.nav.rubric],
];
const ADMIN_PAGES: ReadonlyArray<readonly [string, NavKey | undefined, string]> = [
  ["cases", "cases", shellCopy.nav.cases],
  ["cases/:id", "cases", shellCopy.nav.cases],
  ["users", "users", shellCopy.nav.users],
  ["users/:id", "users", shellCopy.nav.users],
  ["audit", "audit", shellCopy.nav.audit],
  // Task 14: after the review-entry acknowledgement RPC succeeds, call refresh() so review_entered updates.
  ["enter-review", undefined, shellCopy.toReview],
  ["reviewers", "reviewers", shellCopy.nav.reviewers],
  ["classifier", "classifier", shellCopy.nav.classifier],
  ["settings", "settings", shellCopy.nav.settings],
  ["staff", "staff", shellCopy.nav.staff],
];

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login/*" element={<AuthRoute />} />
      <Route element={<RequireStaff />}>
        <Route index element={<Home />} />
        <Route path="review" element={<AreaGuard area="review" />}>
          <Route index element={<Placeholder area="review" nav="tasks" title={reviewCopy.queueTitle} />} />
          {REVIEW_PAGES.map(([path, nav, title]) => (
            <Route key={path} path={path} element={<Placeholder area="review" nav={nav} title={title} />} />
          ))}
        </Route>
        <Route path="admin" element={<AreaGuard area="admin" />}>
          {/* 8a: the dashboard is 8b, so /admin opens the cases. */}
          <Route index element={<Navigate to="cases" replace />} />
          {ADMIN_PAGES.map(([path, nav, title]) => (
            <Route key={path} path={path} element={<Placeholder area="admin" nav={nav} title={title} />} />
          ))}
        </Route>
        <Route path="*" element={<Home />} />
      </Route>
    </Routes>
  );
}
