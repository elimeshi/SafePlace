import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useSession } from "./auth/SessionContext";
import { AUTH_PATH, areaAccess, homePath, type Area } from "./auth/state";
import type { NavKey } from "./components/Shell";
import { shellCopy } from "./copy/shell";
import { AuthRoute, SessionError, SetPasswordRoute } from "./pages/Auth";
import { NoAccess, Placeholder } from "./pages/Placeholder";
import { AuditPage } from "./pages/admin/AuditPage";
import { CaseRoute } from "./pages/admin/CasePage";
import { CasesPage } from "./pages/admin/CasesPage";
import { UserRoute, UsersPage } from "./pages/admin/UserPage";
import { EnterReview } from "./pages/review/EnterReview";
import { HistoryPage } from "./pages/review/HistoryPage";
import { QueuePage } from "./pages/review/QueuePage";
import { TaskRoute } from "./pages/review/TaskPage";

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

// Placeholders until milestone 8b fills them.
const ADMIN_PAGES: ReadonlyArray<readonly [string, NavKey | undefined, string]> = [
  ["reviewers", "reviewers", shellCopy.nav.reviewers],
  ["classifier", "classifier", shellCopy.nav.classifier],
  ["settings", "settings", shellCopy.nav.settings],
  ["staff", "staff", shellCopy.nav.staff],
];

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login/set-password" element={<SetPasswordRoute />} />
      <Route path="/login/*" element={<AuthRoute />} />
      <Route element={<RequireStaff />}>
        <Route index element={<Home />} />
        <Route path="review" element={<AreaGuard area="review" />}>
          <Route index element={<QueuePage />} />
          <Route path="task/:id" element={<TaskRoute />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="rubric" element={<Placeholder area="review" nav="rubric" title={shellCopy.nav.rubric} />} />
        </Route>
        <Route path="admin" element={<AreaGuard area="admin" />}>
          {/* 8a: the dashboard is 8b, so /admin opens the cases. */}
          <Route index element={<Navigate to="cases" replace />} />
          <Route path="enter-review" element={<EnterReview />} />
          <Route path="cases" element={<CasesPage />} />
          <Route path="cases/:id" element={<CaseRoute />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="users/:id" element={<UserRoute />} />
          <Route path="audit" element={<AuditPage />} />
          {ADMIN_PAGES.map(([path, nav, title]) => (
            <Route key={path} path={path} element={<Placeholder area="admin" nav={nav} title={title} />} />
          ))}
        </Route>
        <Route path="*" element={<Home />} />
      </Route>
    </Routes>
  );
}
