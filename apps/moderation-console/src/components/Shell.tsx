import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSession } from "../auth/SessionContext";
import type { Area } from "../auth/state";
import { shellCopy } from "../copy/shell";
import { Icon, type IconName } from "./Icon";
import { Avatar } from "./Pill";

export type NavKey = keyof typeof shellCopy.nav;

const NAV: Readonly<Record<Area, ReadonlyArray<readonly [NavKey, IconName, string] | "-">>> = {
  review: [
    ["tasks", "image", "/review"],
    ["history", "history", "/review/history"],
    ["rubric", "help", "/review/rubric"],
  ],
  // Lab order; every 8b item is built.
  admin: [
    ["dash", "dashboard", "/admin"],
    ["cases", "briefcase", "/admin/cases"],
    ["users", "user", "/admin/users"],
    ["audit", "list", "/admin/audit"],
    "-",
    ["reviewers", "users", "/admin/reviewers"],
    ["classifier", "cpu", "/admin/classifier"],
    ["settings", "sliders", "/admin/settings"],
    ["staff", "key", "/admin/staff"],
  ],
};

export const Wordmark = () => (
  <span className="wm">
    Safe<span className="mid">·</span>Place
  </span>
);

export interface ShellProps {
  area: Area;
  /** The highlighted rail item; omit for none (e.g. the no-access screen). */
  nav?: NavKey;
  title?: ReactNode;
  /** Breadcrumb in place of the title (case and task pages). */
  crumb?: ReactNode;
  /** Top-bar end slot. Undefined gives the admin area its user search; pass null for nothing. */
  topRight?: ReactNode;
  counts?: Partial<Record<NavKey, { n: number; hot?: boolean }>>;
  /** Dialogs and drawers, rendered over the whole frame. */
  overlay?: ReactNode;
  children: ReactNode;
}

/** The locked console frame: side rail at the inline start (right in RTL), top bar, body. */
export function Shell({ area, nav, title, crumb, topRight, counts, overlay, children }: ShellProps) {
  const { state, signOut } = useSession();
  const navigate = useNavigate();
  const me = state?.me;
  const role = me?.role ?? "reviewer";
  const adminInReview = area === "review" && role !== "reviewer";
  const name = me?.display_name ?? shellCopy.role[role];

  return (
    <div className="desk">
      {adminInReview && (
        <div className="c-banner amber" role="status">
          <Icon name="alert" />
          <span>{shellCopy.adminInReviewBanner}</span>
          <span className="sp" />
          <Link to="/admin">{shellCopy.adminInReviewExit}</Link>
        </div>
      )}
      <div className="c-wrap">
        <aside className="c-side">
          <div className="c-brand">
            <Wordmark />
            <small>{shellCopy.area[area]}</small>
          </div>
          <nav className="c-nav" aria-label={shellCopy.navLabel}>
            {NAV[area].map((item, i) => {
              if (item === "-") return <i key={i} className="sep" />;
              const [key, icon, to] = item;
              const count = counts?.[key];
              return (
                <Link key={key} to={to} className={nav === key ? "on" : undefined} aria-current={nav === key ? "page" : undefined}>
                  <Icon name={icon} />
                  <span>{shellCopy.nav[key]}</span>
                  {count && count.n > 0 && <span className={`ct${count.hot ? " hot" : ""}`}>{count.n}</span>}
                </Link>
              );
            })}
          </nav>
          <div className="foot">
            {area === "admin" && (
              <Link className="gate" to="/admin/enter-review">
                <Icon name="alert" />
                <span>{shellCopy.toReview}</span>
              </Link>
            )}
            {adminInReview && (
              <Link className="gate back" to="/admin">
                <Icon name="chevl" />
                <span>{shellCopy.backToAdmin}</span>
              </Link>
            )}
            <div className="c-me">
              <Avatar name={name} size={34} />
              <div>
                <b>{name}</b>
                <span>{shellCopy.role[role]}</span>
              </div>
              <button type="button" className="out" aria-label={shellCopy.signOut} onClick={() => void signOut()}>
                <Icon name="logout" />
              </button>
            </div>
          </div>
        </aside>
        <div className="c-main">
          <header className="c-top">
            {crumb ? <span className="crumb">{crumb}</span> : <h1>{title}</h1>}
            <span className="sp" />
            {topRight !== undefined
              ? topRight
              : area === "admin" && (
                  <form
                    className="c-search"
                    role="search"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
                      if (q) navigate(`/admin/users?q=${encodeURIComponent(q)}`);
                    }}
                  >
                    <Icon name="search" />
                    <input name="q" type="search" placeholder={shellCopy.search} aria-label={shellCopy.search} />
                  </form>
                )}
          </header>
          <main className="c-body">{children}</main>
        </div>
      </div>
      {overlay}
    </div>
  );
}
