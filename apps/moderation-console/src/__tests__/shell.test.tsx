import { readFileSync } from "node:fs";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TOKENS_CSS_PATH, tokensCss } from "../../scripts/tokens-css";
import { AppRoutes } from "../App";
import { SlaPill } from "../components/Pill";
import { Shell } from "../components/Shell";
import { shellCopy } from "../copy/shell";
import { reviewCopy } from "../copy/review";
import { staffCopy } from "../copy/admin";
import { fakeApi, renderAt, staff } from "./helpers";

afterEach(cleanup);

it("tokens.css is in sync with @safeplace/design-tokens (run `pnpm tokens`)", () => {
  expect(readFileSync(TOKENS_CSS_PATH, "utf8")).toBe(tokensCss());
});

describe("role guard", () => {
  it.each([
    ["reviewer", {}, "/admin/cases", shellCopy.noAccess.heading],
    ["reviewer", {}, "/admin", shellCopy.noAccess.heading],
    ["reviewer", {}, "/review", reviewCopy.queueTitle],
    ["admin", {}, "/admin/cases", shellCopy.nav.cases],
    ["admin", {}, "/admin", shellCopy.nav.dash],
    ["admin", {}, "/admin/nowhere", shellCopy.nav.dash],
    ["admin", {}, "/admin/staff", staffCopy.title],
    ["admin", {}, "/review", shellCopy.toReview],
    ["senior_admin", { review_entered: true }, "/review", reviewCopy.queueTitle],
  ] as const)("%s %j on %s sees %s", async (role, over, path, heading) => {
    renderAt(path, fakeApi(staff(role, over)), <AppRoutes />);
    // The review-entry warning repeats its title in the top bar and the card (lab aEnterReview).
    expect((await screen.findAllByRole("heading", { name: heading })).length).toBeGreaterThan(0);
  });
});

describe("Shell nav per role", () => {
  const { nav } = shellCopy;
  it.each([
    ["reviewer", "review", [nav.tasks, nav.history, nav.rubric], null],
    ["admin", "admin", [nav.dash, nav.cases, nav.users, nav.audit, nav.reviewers, nav.classifier, nav.settings, nav.staff], shellCopy.toReview],
    ["senior_admin", "review", [nav.tasks, nav.history, nav.rubric], shellCopy.backToAdmin],
  ] as const)("%s in the %s area", async (role, area, items, gate) => {
    renderAt("/", fakeApi(staff(role)), <Shell area={area} title="t">body</Shell>);
    expect(await screen.findByText(shellCopy.role[role])).toBeTruthy();
    const rail = screen.getByRole("navigation");
    expect(within(rail).getAllByRole("link").map((a) => a.textContent)).toEqual(items);
    expect(screen.queryByText(shellCopy.toReview) !== null || screen.queryByText(shellCopy.backToAdmin) !== null).toBe(gate !== null);
    if (gate) expect(screen.getByText(gate)).toBeTruthy();
    // The amber media-area banner shows exactly when an admin is in the review area.
    expect(screen.queryByText(shellCopy.adminInReviewBanner) !== null).toBe(role !== "reviewer" && area === "review");
  });
});

it.each(["ok", "risk", "late"] as const)("SlaPill %s carries the lab state class", (state) => {
  const { container } = render(<SlaPill state={state}>x</SlaPill>);
  expect(container.firstElementChild?.className).toBe(`c-sla ${state}`);
});
